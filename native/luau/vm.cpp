// StudioR Luau VM host: a small C API over the official Luau VM and compiler.
// The Roblox API emulation itself lives in src/preview/runtime/prelude/*.luau; this file only
// provides what plain Luau cannot: typed userdata, chunk loading, JSON, output and time limits.
#include "lua.h"
#include "lualib.h"
#include "luacode.h"
#include "Luau/Common.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define EXPORT extern "C" EMSCRIPTEN_KEEPALIVE
static double nowMs() { return emscripten_get_now(); }
#else
#include <chrono>
#define EXPORT extern "C"
static double nowMs()
{
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}
#endif

struct Vm
{
    lua_State* L = nullptr;
    std::string out;    // queued commands for the host, one JSON document per line
    std::string result; // last call result
    double deadline = 0;
    double budgetMs = 2000;
    size_t used = 0;
    size_t limit = 256u * 1024u * 1024u;
    int dispatchRef = LUA_NOREF;
};

static Vm* vmOf(lua_State* L)
{
    return static_cast<Vm*>(lua_callbacks(L)->userdata);
}

static void* allocLimited(void* ud, void* ptr, size_t osize, size_t nsize)
{
    Vm* vm = static_cast<Vm*>(ud);
    if (nsize == 0)
    {
        vm->used -= osize;
        free(ptr);
        return nullptr;
    }
    if (nsize > osize && vm->used + (nsize - osize) > vm->limit)
        return nullptr;
    void* p = realloc(ptr, nsize);
    if (p)
        vm->used += nsize - osize;
    return p;
}

// ---------------------------------------------------------------- JSON
static void jsonString(std::string& o, const char* s, size_t n)
{
    static const char* hex = "0123456789abcdef";
    o += '"';
    for (size_t i = 0; i < n; ++i)
    {
        unsigned char c = (unsigned char)s[i];
        switch (c)
        {
        case '"': o += "\\\""; break;
        case '\\': o += "\\\\"; break;
        case '\n': o += "\\n"; break;
        case '\r': o += "\\r"; break;
        case '\t': o += "\\t"; break;
        default:
            if (c < 0x20)
            {
                o += "\\u00";
                o += hex[c >> 4];
                o += hex[c & 15];
            }
            else
                o += (char)c;
        }
    }
    o += '"';
}

static void jsonEncode(lua_State* L, int idx, std::string& o, int depth)
{
    if (depth > 64)
        luaL_error(L, "tables cannot be cyclic");
    idx = lua_absindex(L, idx);
    switch (lua_type(L, idx))
    {
    case LUA_TNIL: o += "null"; break;
    case LUA_TBOOLEAN: o += lua_toboolean(L, idx) ? "true" : "false"; break;
    case LUA_TNUMBER:
    {
        double d = lua_tonumber(L, idx);
        if (!std::isfinite(d))
        {
            o += "null";
            break;
        }
        char b[40];
        if (d == std::floor(d) && std::fabs(d) < 1e15)
            snprintf(b, sizeof b, "%.0f", d);
        else
            snprintf(b, sizeof b, "%.17g", d);
        o += b;
        break;
    }
    case LUA_TSTRING:
    {
        size_t n;
        const char* s = lua_tolstring(L, idx, &n);
        jsonString(o, s, n);
        break;
    }
    case LUA_TTABLE:
    {
        luaL_checkstack(L, 6, "json");
        int n = lua_objlen(L, idx);
        bool hasOther = false;
        if (n == 0)
        {
            lua_pushnil(L);
            if (lua_next(L, idx))
            {
                hasOther = true;
                lua_pop(L, 2);
            }
        }
        if (n > 0 || !hasOther)
        {
            o += '[';
            for (int i = 1; i <= n; ++i)
            {
                if (i > 1)
                    o += ',';
                lua_rawgeti(L, idx, i);
                jsonEncode(L, -1, o, depth + 1);
                lua_pop(L, 1);
            }
            o += ']';
            break;
        }
        o += '{';
        bool first = true;
        lua_pushnil(L);
        while (lua_next(L, idx))
        {
            if (lua_type(L, -2) == LUA_TSTRING)
            {
                if (!first)
                    o += ',';
                first = false;
                size_t kn;
                const char* k = lua_tolstring(L, -2, &kn);
                jsonString(o, k, kn);
                o += ':';
                jsonEncode(L, -1, o, depth + 1);
            }
            lua_pop(L, 1);
        }
        o += '}';
        break;
    }
    default:
        o += "null"; // Roblox's JSONEncode writes null for values JSON cannot hold
    }
}

struct JsonReader
{
    lua_State* L;
    const char* p;
    const char* e;
    [[noreturn]] void fail() { luaL_error(L, "Can't parse JSON"); }
    void ws()
    {
        while (p < e && (*p == ' ' || *p == '\n' || *p == '\r' || *p == '\t'))
            ++p;
    }
    void utf8(std::string& s, unsigned c)
    {
        if (c < 0x80)
            s += (char)c;
        else if (c < 0x800)
        {
            s += (char)(0xC0 | (c >> 6));
            s += (char)(0x80 | (c & 63));
        }
        else if (c < 0x10000)
        {
            s += (char)(0xE0 | (c >> 12));
            s += (char)(0x80 | ((c >> 6) & 63));
            s += (char)(0x80 | (c & 63));
        }
        else
        {
            s += (char)(0xF0 | (c >> 18));
            s += (char)(0x80 | ((c >> 12) & 63));
            s += (char)(0x80 | ((c >> 6) & 63));
            s += (char)(0x80 | (c & 63));
        }
    }
    unsigned hex4()
    {
        if (e - p < 4)
            fail();
        unsigned v = 0;
        for (int i = 0; i < 4; ++i)
        {
            char c = *p++;
            v <<= 4;
            if (c >= '0' && c <= '9') v |= c - '0';
            else if (c >= 'a' && c <= 'f') v |= c - 'a' + 10;
            else if (c >= 'A' && c <= 'F') v |= c - 'A' + 10;
            else fail();
        }
        return v;
    }
    void str()
    {
        std::string s;
        ++p;
        while (true)
        {
            if (p >= e)
                fail();
            char c = *p++;
            if (c == '"')
                break;
            if (c != '\\')
            {
                s += c;
                continue;
            }
            if (p >= e)
                fail();
            c = *p++;
            switch (c)
            {
            case 'n': s += '\n'; break;
            case 't': s += '\t'; break;
            case 'r': s += '\r'; break;
            case 'b': s += '\b'; break;
            case 'f': s += '\f'; break;
            case 'u':
            {
                unsigned u = hex4();
                if (u >= 0xD800 && u < 0xDC00 && e - p >= 6 && p[0] == '\\' && p[1] == 'u')
                {
                    p += 2;
                    unsigned lo = hex4();
                    u = 0x10000 + ((u - 0xD800) << 10) + (lo - 0xDC00);
                }
                utf8(s, u);
                break;
            }
            default: s += c;
            }
        }
        lua_pushlstring(L, s.data(), s.size());
    }
    void value(int depth)
    {
        if (depth > 128)
            fail();
        luaL_checkstack(L, 4, "json");
        ws();
        if (p >= e)
            fail();
        if (*p == '"')
            return str();
        if (*p == '{')
        {
            ++p;
            lua_newtable(L);
            ws();
            if (p < e && *p == '}')
            {
                ++p;
                return;
            }
            while (true)
            {
                ws();
                if (p >= e || *p != '"')
                    fail();
                str();
                ws();
                if (p >= e || *p++ != ':')
                    fail();
                value(depth + 1);
                lua_rawset(L, -3);
                ws();
                if (p >= e)
                    fail();
                char c = *p++;
                if (c == '}')
                    return;
                if (c != ',')
                    fail();
            }
        }
        if (*p == '[')
        {
            ++p;
            lua_newtable(L);
            ws();
            if (p < e && *p == ']')
            {
                ++p;
                return;
            }
            for (int i = 1;; ++i)
            {
                value(depth + 1);
                lua_rawseti(L, -2, i);
                ws();
                if (p >= e)
                    fail();
                char c = *p++;
                if (c == ']')
                    return;
                if (c != ',')
                    fail();
            }
        }
        if (e - p >= 4 && !strncmp(p, "true", 4)) { p += 4; lua_pushboolean(L, 1); return; }
        if (e - p >= 5 && !strncmp(p, "false", 5)) { p += 5; lua_pushboolean(L, 0); return; }
        if (e - p >= 4 && !strncmp(p, "null", 4)) { p += 4; lua_pushnil(L); return; }
        char* end = nullptr;
        double d = strtod(p, &end);
        if (end == p)
            fail();
        p = end;
        lua_pushnumber(L, d);
    }
};

static int hostJsonEncode(lua_State* L)
{
    std::string o;
    lua_settop(L, 1);
    jsonEncode(L, 1, o, 0);
    lua_pushlstring(L, o.data(), o.size());
    return 1;
}

static int hostJsonDecode(lua_State* L)
{
    size_t n;
    const char* s = luaL_checklstring(L, 1, &n);
    JsonReader r{L, s, s + n};
    r.value(0);
    r.ws();
    if (r.p != r.e)
        r.fail();
    return 1;
}

// ---------------------------------------------------------------- host functions
static int hostEmit(lua_State* L)
{
    Vm* vm = vmOf(L);
    lua_settop(L, 1);
    jsonEncode(L, 1, vm->out, 0);
    vm->out += '\n';
    return 0;
}

// host.newobject(metatable) -> userdata whose typeof() is metatable.__type
static int hostNewObject(lua_State* L)
{
    luaL_checktype(L, 1, LUA_TTABLE);
    lua_newuserdata(L, 0);
    lua_pushvalue(L, 1);
    lua_setmetatable(L, -2);
    return 1;
}

// host.setvectormeta(metatable) gives the native vector type its Vector3 face
static int hostSetVectorMeta(lua_State* L)
{
    luaL_checktype(L, 1, LUA_TTABLE);
    lua_pushvector(L, 0, 0, 0);
    lua_pushvalue(L, 1);
    lua_setmetatable(L, -2);
    return 0;
}

// host.load(source, chunkname, env) -> function | nil, error
static int hostLoad(lua_State* L)
{
    size_t n;
    const char* src = luaL_checklstring(L, 1, &n);
    const char* name = luaL_checkstring(L, 2);
    lua_CompileOptions opts = {};
    opts.optimizationLevel = 1;
    opts.debugLevel = 1;
    opts.vectorLib = "Vector3";
    opts.vectorCtor = "new";
    opts.vectorType = "Vector3";
    size_t bn = 0;
    char* bc = luau_compile(src, n, &opts, &bn);
    int env = lua_istable(L, 3) ? 3 : 0;
    int ok = luau_load(L, name, bc, bn, env);
    free(bc);
    if (ok != 0)
    {
        lua_pushnil(L);
        lua_insert(L, -2);
        return 2;
    }
    return 1;
}

#ifdef __EMSCRIPTEN__
// A question the script needs answered at once (raycasts, key state): calls Module.onSync(vm, op, payload).
EM_JS(char*, jsSync, (void* vm, const char* op, const char* payload), {
    var out = Module["onSync"] ? Module["onSync"](vm, UTF8ToString(op), UTF8ToString(payload)) : "null";
    var n = lengthBytesUTF8(out) + 1;
    var p = _malloc(n);
    stringToUTF8(out, p, n);
    return p;
});
#else
static char* jsSync(void*, const char*, const char*) { return strdup("null"); }
#endif

// host.sync(op, value) -> value
static int hostSync(lua_State* L)
{
    const char* op = luaL_checkstring(L, 1);
    std::string payload;
    lua_settop(L, 2);
    jsonEncode(L, 2, payload, 0);
    char* res = jsSync(vmOf(L), op, payload.c_str());
    std::string text(res);
    free(res);
    JsonReader r{L, text.data(), text.data() + text.size()};
    r.value(0);
    return 1;
}

static int hostNow(lua_State* L)
{
    lua_pushnumber(L, nowMs() / 1000.0);
    return 1;
}

static int hostMemory(lua_State* L)
{
    lua_pushnumber(L, (double)vmOf(L)->used);
    return 1;
}

static void interrupt(lua_State* L, int gc)
{
    if (gc >= 0)
        return;
    // Reading the clock costs more than the loop iteration it guards, so look only now and then.
    static unsigned ticks = 0;
    if (++ticks & 127)
        return;
    Vm* vm = vmOf(L);
    if (vm && vm->deadline > 0 && nowMs() > vm->deadline)
    {
        // Give error handlers a moment to report before firing again.
        vm->deadline = nowMs() + 250;
        luaL_checkstack(L, 1, "timeout");
        luaL_error(L, "Script timeout: exhausted allowed execution time");
    }
}

EXPORT Vm* vm_new()
{
    Vm* vm = new Vm();
    vm->L = lua_newstate(allocLimited, vm);
    if (!vm->L)
    {
        delete vm;
        return nullptr;
    }
    lua_State* L = vm->L;
    lua_callbacks(L)->userdata = vm;
    lua_callbacks(L)->interrupt = interrupt;
    luaL_openlibs(L);
    lua_newtable(L);
    const luaL_Reg fns[] = {
        {"emit", hostEmit}, {"newobject", hostNewObject}, {"setvectormeta", hostSetVectorMeta}, {"load", hostLoad}, {"sync", hostSync},
        {"now", hostNow}, {"memory", hostMemory}, {"jsonencode", hostJsonEncode}, {"jsondecode", hostJsonDecode}, {nullptr, nullptr}};
    for (const luaL_Reg* f = fns; f->name; ++f)
    {
        lua_pushcfunction(L, f->func, f->name);
        lua_setfield(L, -2, f->name);
    }
    lua_setglobal(L, "__host");
    return vm;
}

EXPORT void vm_free(Vm* vm)
{
    if (!vm)
        return;
    lua_close(vm->L);
    delete vm;
}

EXPORT void vm_set_limits(Vm* vm, double budgetMs, double memoryMb)
{
    vm->budgetMs = budgetMs;
    vm->limit = (size_t)(memoryMb * 1024 * 1024);
}

// Runs trusted prelude source on the main state. Returns 0 on success; the error is in vm_result.
EXPORT int vm_prelude(Vm* vm, const char* src, const char* name)
{
    lua_State* L = vm->L;
    vm->result.clear();
    size_t bn = 0;
    char* bc = luau_compile(src, strlen(src), nullptr, &bn);
    int st = luau_load(L, name, bc, bn, 0);
    free(bc);
    vm->deadline = nowMs() + 10000;
    if (st == 0)
        st = lua_pcall(L, 0, 0, 0);
    vm->deadline = 0;
    if (st != 0)
    {
        const char* m = lua_tostring(L, -1);
        vm->result = m ? m : "unknown error";
        lua_pop(L, 1);
        return 1;
    }
    return 0;
}

// Calls the global function __dispatch(op, payload) set by the prelude. Payload and result are strings.
EXPORT int vm_call(Vm* vm, const char* op, const char* payload)
{
    lua_State* L = vm->L;
    vm->result.clear();
    vm->deadline = nowMs() + vm->budgetMs;
    int top = lua_gettop(L);
    lua_getglobal(L, "__dispatch");
    lua_pushstring(L, op);
    lua_pushstring(L, payload);
    int st = lua_pcall(L, 2, 1, 0);
    vm->deadline = 0;
    size_t n = 0;
    const char* s = lua_tolstring(L, -1, &n);
    if (s)
        vm->result.assign(s, n);
    lua_settop(L, top);
    return st;
}

EXPORT const char* vm_result(Vm* vm)
{
    return vm->result.c_str();
}

EXPORT const char* vm_out(Vm* vm)
{
    return vm->out.c_str();
}

EXPORT void vm_out_clear(Vm* vm)
{
    vm->out.clear();
}

EXPORT double vm_memory(Vm* vm)
{
    return (double)vm->used;
}

EXPORT void vm_gc(Vm* vm)
{
    lua_gc(vm->L, LUA_GCCOLLECT, 0);
}
