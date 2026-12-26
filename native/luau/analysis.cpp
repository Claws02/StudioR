// StudioR Luau analysis host: type checking, linting, completion and hover from the official
// Luau analysis library, over an in-memory tree of scripts named "game/Service/Folder/Script".
#include "Luau/Ast.h"
#include "Luau/AstQuery.h"
#include "Luau/Autocomplete.h"
#include "Luau/BuiltinDefinitions.h"
#include "Luau/Common.h"
#include "Luau/Error.h"
#include "Luau/Frontend.h"
#include "Luau/Linter.h"
#include "Luau/ToString.h"
#include "Luau/TypeInfer.h"
#include "Luau/ConstraintSolver.h"
#include "Luau/TypePack.h"
#include "Luau/ParseResult.h"
#include "Luau/Parser.h"

#include <cstring>
#include <memory>
#include <string>
#include <unordered_map>
#include <unordered_set>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
#else
#define EXPORT extern "C"
#endif

using namespace Luau;

static void js(std::string& o, const std::string& s)
{
    static const char* hex = "0123456789abcdef";
    o += '"';
    for (unsigned char c : s)
    {
        if (c == '"' || c == '\\')
        {
            o += '\\';
            o += (char)c;
        }
        else if (c == '\n')
            o += "\\n";
        else if (c < 0x20)
        {
            o += "\\u00";
            o += hex[c >> 4];
            o += hex[c & 15];
        }
        else
            o += (char)c;
    }
    o += '"';
}

static void loc(std::string& o, const Location& l)
{
    o += "\"l0\":" + std::to_string(l.begin.line) + ",\"c0\":" + std::to_string(l.begin.column) + ",\"l1\":" + std::to_string(l.end.line) +
         ",\"c1\":" + std::to_string(l.end.column);
}

static std::string parentOf(const std::string& n)
{
    size_t p = n.rfind('/');
    return p == std::string::npos ? std::string() : n.substr(0, p);
}

struct Files : FileResolver
{
    std::unordered_map<std::string, std::string> source;

    std::optional<SourceCode> readSource(const ModuleName& name) override
    {
        auto it = source.find(name);
        if (it == source.end())
            return std::nullopt;
        return SourceCode{it->second, SourceCode::Module};
    }

    static std::optional<ModuleInfo> child(const ModuleInfo* ctx, const std::string& key)
    {
        if (!ctx)
            return std::nullopt;
        if (key == "Parent")
        {
            std::string p = parentOf(ctx->name);
            if (p.empty())
                return std::nullopt;
            return ModuleInfo{p, ctx->optional};
        }
        return ModuleInfo{ctx->name + "/" + key, ctx->optional};
    }

    // Follows script.Parent.X, game:GetService("X"), X:WaitForChild("Y") and X["Y"] to a script path.
    std::optional<ModuleInfo> resolveModule(const ModuleInfo* ctx, AstExpr* expr, const TypeCheckLimits&) override
    {
        if (AstExprGlobal* g = expr->as<AstExprGlobal>())
        {
            std::string n = g->name.value;
            if (n == "game")
                return ModuleInfo{"game"};
            if (n == "workspace")
                return ModuleInfo{"game/Workspace"};
            if (n == "script" && ctx)
                return ModuleInfo{ctx->name};
            return std::nullopt;
        }
        if (AstExprIndexName* i = expr->as<AstExprIndexName>())
            return child(ctx, i->index.value);
        if (AstExprIndexExpr* i = expr->as<AstExprIndexExpr>())
        {
            if (AstExprConstantString* s = i->index->as<AstExprConstantString>())
                return child(ctx, std::string(s->value.data, s->value.size));
            return std::nullopt;
        }
        if (AstExprCall* c = expr->as<AstExprCall>(); c && c->self && c->args.size >= 1)
        {
            AstExprConstantString* s = c->args.data[0]->as<AstExprConstantString>();
            AstExprIndexName* f = c->func->as<AstExprIndexName>();
            if (!s || !f)
                return std::nullopt;
            std::string m = f->index.value;
            if (m == "GetService" || m == "WaitForChild" || m == "FindFirstChild")
                return child(ctx, std::string(s->value.data, s->value.size));
        }
        return std::nullopt;
    }
};

struct Configs : ConfigResolver
{
    Config config;
    Configs() { config.mode = Mode::Strict; }
    const Config& getConfig(const ModuleName&, const TypeCheckLimits&) const override { return config; }
};

struct Session
{
    Files files;
    Configs configs;
    std::unique_ptr<Frontend> frontend;
    std::string result;
    std::unordered_map<std::string, std::string> children; // instance name -> class, or "" when several classes share it
};

static Session* S = nullptr;

// Gives a call the type its string argument names: Instance.new("Part") is a Part, GetService("Players") is Players.
struct ByName final : MagicFunction
{
    enum Kind { Class, MaybeClass, Child, MaybeChild } kind;
    explicit ByName(Kind k) : kind(k) {}

    std::optional<WithPredicate<TypePackId>> handleOldSolver(TypeChecker&, const ScopePtr&, const AstExprCall&, WithPredicate<TypePackId>) override
    {
        return std::nullopt;
    }
    bool infer(const MagicFunctionCallContext& cx) override
    {
        if (cx.callSite->args.size < 1)
            return false;
        AstExprConstantString* str = cx.callSite->args.data[0]->as<AstExprConstantString>();
        if (!str)
            return false;
        std::string name(str->value.data, str->value.size);
        if (kind == Child || kind == MaybeChild)
        {
            auto it = S->children.find(name);
            if (it == S->children.end() || it->second.empty())
                return false;
            name = it->second;
        }
        std::optional<TypeFun> tf = S->frontend->globals.globalScope->lookupType(name);
        if (!tf || !get<ExternType>(follow(tf->type)))
            return false;
        TypeId t = tf->type;
        if (kind == MaybeClass || kind == MaybeChild)
            t = cx.solver->arena->addType(UnionType{{t, cx.solver->builtinTypes->nilType}});
        asMutable(cx.result)->ty.emplace<BoundTypePack>(cx.solver->arena->addTypePack({t}));
        return true;
    }
};

// part:Clone() has the type of part.
struct SelfType final : MagicFunction
{
    std::optional<WithPredicate<TypePackId>> handleOldSolver(TypeChecker&, const ScopePtr&, const AstExprCall&, WithPredicate<TypePackId>) override
    {
        return std::nullopt;
    }
    bool infer(const MagicFunctionCallContext& cx) override
    {
        const auto& [head, tail] = flatten(cx.arguments);
        if (head.empty())
            return false;
        asMutable(cx.result)->ty.emplace<BoundTypePack>(cx.solver->arena->addTypePack({head[0]}));
        return true;
    }
};

// if x:IsA("BasePart") then ... x is a BasePart here
struct IsA final : MagicFunction
{
    std::optional<WithPredicate<TypePackId>> handleOldSolver(TypeChecker&, const ScopePtr&, const AstExprCall&, WithPredicate<TypePackId>) override
    {
        return std::nullopt;
    }
    bool infer(const MagicFunctionCallContext&) override { return false; }
    void refine(const MagicRefinementContext& cx) override
    {
        if (cx.callSite->args.size != 1 || cx.discriminantTypes.empty() || !cx.discriminantTypes[0])
            return;
        AstExprConstantString* str = cx.callSite->args.data[0]->as<AstExprConstantString>();
        if (!cx.callSite->func->as<AstExprIndexName>() || !str)
            return;
        std::optional<TypeFun> tf = cx.scope->lookupType(std::string(str->value.data, str->value.size));
        if (!tf || !get<BlockedType>(*cx.discriminantTypes[0]))
            return;
        asMutable(*cx.discriminantTypes[0])->ty.emplace<BoundType>(tf->type);
    }
};

static void attach(const GlobalTypes& g, const char* cls, const char* method, std::shared_ptr<MagicFunction> fn)
{
    std::optional<TypeFun> tf = g.globalScope->lookupType(cls);
    if (!tf)
        return;
    if (ExternType* et = getMutable<ExternType>(follow(tf->type)))
    {
        auto it = et->props.find(method);
        if (it != et->props.end() && it->second.readTy)
            attachMagicFunction(follow(*it->second.readTy), std::move(fn));
    }
}

EXPORT int an_init(const char* definitions, int newSolver)
{
    delete S;
    S = new Session();
    FrontendOptions opts;
    opts.retainFullTypeGraphs = true;
    opts.runLintChecks = true;
    S->frontend = std::make_unique<Frontend>(newSolver ? SolverMode::New : SolverMode::Old, &S->files, &S->configs, opts);
    Frontend& f = *S->frontend;
    int ok = 1;
    for (int pass = 0; pass < (newSolver ? 1 : 2); ++pass)
    {
        GlobalTypes& g = pass ? f.globalsForAutocomplete : f.globals;
        unfreeze(g.globalTypes);
        registerBuiltinGlobals(f, g, pass == 1);
        LoadDefinitionFileResult r = f.loadDefinitionFile(g, g.globalScope, definitions, "@roblox", false, pass == 1);
        if (!r.success)
        {
            ok = 0;
            S->result.clear();
            for (const ParseError& e : r.parseResult.errors)
                S->result += std::to_string(e.getLocation().begin.line + 1) + ": " + e.getMessage() + "\n";
            if (r.module)
                for (const TypeError& e : r.module->errors)
                    S->result += std::to_string(e.location.begin.line + 1) + ": " + toString(e) + "\n";
        }
        attach(g, "ServiceProvider", "GetService", std::make_shared<ByName>(ByName::Class));
        attach(g, "ServiceProvider", "FindService", std::make_shared<ByName>(ByName::MaybeClass));
        attach(g, "Instance", "WaitForChild", std::make_shared<ByName>(ByName::Child));
        attach(g, "Instance", "FindFirstChild", std::make_shared<ByName>(ByName::MaybeChild));
        for (const char* m : {"FindFirstChildOfClass", "FindFirstChildWhichIsA", "FindFirstAncestorOfClass", "FindFirstAncestorWhichIsA"})
            attach(g, "Instance", m, std::make_shared<ByName>(ByName::MaybeClass));
        attach(g, "Instance", "Clone", std::make_shared<SelfType>());
        attach(g, "Object", "IsA", std::make_shared<IsA>());
        if (auto b = g.globalScope->bindings.find(f.globals.globalNames.names->getOrAdd("Instance")); b != g.globalScope->bindings.end())
            if (TableType* t = getMutable<TableType>(follow(b->second.typeId)))
                if (auto it = t->props.find("new"); it != t->props.end() && it->second.readTy)
                    attachMagicFunction(follow(*it->second.readTy), std::make_shared<ByName>(ByName::Class));
        // Enum.Material works as a type as well as a value.
        auto& enums = g.globalScope->importedTypeBindings["Enum"];
        for (const auto& [n, tf] : g.globalScope->exportedTypeBindings)
            if (n.size() > 4 && n.compare(0, 4, "Enum") == 0 && n != "EnumItem" && n.compare(0, 8, "EnumList") != 0)
                enums[n.substr(4)] = tf;
        freeze(g.globalTypes);
    }
    return ok;
}

EXPORT const char* an_result()
{
    return S ? S->result.c_str() : "";
}

EXPORT void an_set(const char* name, const char* source)
{
    if (!S)
        return;
    S->files.source[name] = source;
    S->frontend->markDirty(name);
}

EXPORT void an_remove(const char* name)
{
    if (!S)
        return;
    S->files.source.erase(name);
    S->frontend->markDirty(name);
}

EXPORT void an_clear()
{
    if (!S)
        return;
    S->files.source.clear();
    S->frontend->clear();
}

// One "name\tclass" per line, so workspace.MyDoor is known and WaitForChild("MyDoor") has a type.
EXPORT void an_children(const char* names)
{
    if (!S)
        return;
    S->children.clear();
    const char* p = names;
    while (*p)
    {
        const char* e = strchr(p, '\n');
        std::string n = e ? std::string(p, e - p) : std::string(p);
        size_t tab = n.find('\t');
        if (tab != std::string::npos)
        {
            std::string cls = n.substr(tab + 1);
            auto [it, fresh] = S->children.emplace(n.substr(0, tab), cls);
            if (!fresh && it->second != cls)
                it->second.clear();
        }
        if (!e)
            break;
        p = e + 1;
    }
}

EXPORT const char* an_check(const char* name)
{
    if (!S)
        return "[]";
    std::string o = "[";
    bool first = true;
    auto add = [&](const Location& l, const char* sev, const char* code, const std::string& msg)
    {
        if (!first)
            o += ',';
        first = false;
        o += '{';
        loc(o, l);
        o += ",\"severity\":\"";
        o += sev;
        o += "\",\"code\":\"";
        o += code;
        o += "\",\"message\":";
        js(o, msg);
        o += '}';
    };
    try
    {
        CheckResult r = S->frontend->check(name);
        for (const TypeError& e : r.errors)
        {
            if (e.moduleName != name)
                continue;
            if (const SyntaxError* se = get<SyntaxError>(e))
            {
                add(e.location, "error", "SyntaxError", se->message);
                continue;
            }
            std::string key;
            if (const UnknownProperty* up = get<UnknownProperty>(e))
                key = up->key;
            if (!key.empty() && S->children.count(key))
                continue;
            std::string msg = toString(e);
            if (const PropertyAccessViolation* pv = get<PropertyAccessViolation>(e))
            {
                if (S->children.count(pv->key))
                    continue;
                // The solver calls writing to a member that does not exist "read-only". Say what is actually wrong.
                if (const ExternType* et = get<ExternType>(follow(pv->table)); et && !lookupExternTypeProp(et, pv->key))
                    msg = "'" + pv->key + "' is not a member of " + et->name;
            }
            add(e.location, "warning", "TypeError", msg);
        }
        for (const LintWarning& w : r.lintResult.errors)
            add(w.location, "error", LintWarning::getName(w.code), w.text);
        for (const LintWarning& w : r.lintResult.warnings)
            add(w.location, "info", LintWarning::getName(w.code), w.text);
    }
    catch (const std::exception& e)
    {
        add(Location{}, "error", "AnalysisFailure", e.what());
    }
    o += ']';
    S->result = o;
    return S->result.c_str();
}

static const char* kindName(AutocompleteEntryKind k)
{
    switch (k)
    {
    case AutocompleteEntryKind::Property: return "property";
    case AutocompleteEntryKind::Binding: return "variable";
    case AutocompleteEntryKind::Keyword: return "keyword";
    case AutocompleteEntryKind::String: return "text";
    case AutocompleteEntryKind::Type: return "type";
    case AutocompleteEntryKind::Module: return "namespace";
    default: return "text";
    }
}

EXPORT const char* an_complete(const char* name, int line, int col)
{
    if (!S)
        return "[]";
    std::string o = "[";
    try
    {
        FrontendOptions opts = S->frontend->options;
        opts.forAutocomplete = true;
        opts.runLintChecks = false;
        S->frontend->check(name, opts);
        AutocompleteResult r = autocomplete(*S->frontend, name, Position{(unsigned)line, (unsigned)col},
            [](std::string, std::optional<const ExternType*>, std::optional<std::string>) -> std::optional<AutocompleteEntryMap>
            {
                return std::nullopt;
            });
        bool first = true;
        for (const auto& [label, e] : r.entryMap)
        {
            if (!first)
                o += ',';
            first = false;
            o += "{\"label\":";
            js(o, label);
            o += ",\"kind\":\"";
            std::string type;
            bool fn = false;
            if (e.type)
            {
                TypeId t = follow(*e.type);
                fn = get<FunctionType>(t) != nullptr;
                if (const IntersectionType* it = get<IntersectionType>(t); it && !it->parts.empty())
                    fn = get<FunctionType>(follow(it->parts[0])) != nullptr;
                ToStringOptions so;
                so.maxTypeLength = 160;
                so.maxTableLength = 5;
                so.useLineBreaks = false;
                type = toString(t, so);
            }
            o += fn ? "function" : kindName(e.kind);
            o += "\",\"type\":";
            js(o, type);
            o += ",\"correct\":";
            o += e.typeCorrect == TypeCorrectKind::None ? "false" : "true";
            o += ",\"wrongIndex\":";
            o += e.wrongIndexType ? "true" : "false";
            o += ",\"deprecated\":";
            o += e.deprecated ? "true" : "false";
            if (e.containingExternType && *e.containingExternType)
            {
                o += ",\"owner\":";
                js(o, (*e.containingExternType)->name);
            }
            o += '}';
        }
    }
    catch (const std::exception&)
    {
        o = "[";
    }
    o += ']';
    S->result = o;
    return S->result.c_str();
}

EXPORT const char* an_hover(const char* name, int line, int col)
{
    if (!S)
        return "{}";
    std::string o = "{}";
    try
    {
        S->frontend->check(name);
        const SourceModule* sm = S->frontend->getSourceModule(name);
        ModulePtr m = S->frontend->moduleResolver.getModule(name);
        if (sm && m)
        {
            Position pos{(unsigned)line, (unsigned)col};
            std::optional<TypeId> t = findTypeAtPosition(*m, *sm, pos);
            ExprOrLocal eol = findExprOrLocalAtPosition(*sm, pos);
            std::string label, owner;
            Location at{pos, pos};
            if (AstLocal* l = eol.getLocal())
            {
                label = l->name.value;
                at = l->location;
                // A name's own declaration is outside what findBindingAtPosition will report, so look it up by symbol.
                for (ScopePtr sc = findScopeAtPosition(*m, l->location.end); sc && !t; sc = sc->parent)
                    if (auto it = sc->bindings.find(Symbol(l)); it != sc->bindings.end())
                        t = it->second.typeId;
            }
            else if (AstExpr* ex = eol.getExpr())
            {
                at = ex->location;
                if (auto x = ex->as<AstExprIndexName>())
                {
                    label = x->index.value;
                    if (TypeId* pt = m->astTypes.find(x->expr))
                        if (const ExternType* ct = get<ExternType>(follow(*pt)))
                            owner = ct->name;
                }
                else if (auto x = ex->as<AstExprGlobal>())
                    label = x->name.value;
                else if (auto x = ex->as<AstExprLocal>())
                    label = x->local->name.value;
            }
            if (t)
            {
                ToStringOptions so;
                so.maxTypeLength = 400;
                so.maxTableLength = 12;
                o = "{";
                loc(o, at);
                o += ",\"label\":";
                js(o, label);
                o += ",\"owner\":";
                js(o, owner);
                o += ",\"type\":";
                js(o, toString(follow(*t), so));
                o += '}';
            }
        }
    }
    catch (const std::exception&)
    {
        o = "{}";
    }
    S->result = o;
    return S->result.c_str();
}

// Syntax only, without the type definitions: used by tools that must answer instantly.
EXPORT const char* an_parse(const char* source)
{
    static std::string o;
    Allocator allocator;
    AstNameTable names(allocator);
    ParseResult r = Parser::parse(source, strlen(source), names, allocator);
    o = "[";
    bool first = true;
    for (const ParseError& e : r.errors)
    {
        if (!first)
            o += ',';
        first = false;
        o += '{';
        loc(o, e.getLocation());
        o += ",\"severity\":\"error\",\"code\":\"SyntaxError\",\"message\":";
        js(o, e.getMessage());
        o += '}';
    }
    o += ']';
    return o.c_str();
}
