// Builds the API reference (public/reference/*.json) and the Luau type definitions (public/luau/roblox.d.luau) from
// Roblox's open-source documentation, github.com/Roblox/creator-docs (text CC-BY-4.0).
// Usage: node tools/gen-api.mjs <creator-docs checkout>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const repo = process.argv[2];
const ref = join(repo, 'content/en-us/reference/engine');
const root = fileURLToPath(new URL('..', import.meta.url));
const commit = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim();
const studio = readFileSync(join(ref, 'STUDIO_VERSION'), 'utf8').split('\n')[0].trim();
const load = (dir) => readdirSync(join(ref, dir)).filter((f) => f.endsWith('.yaml')).map((f) => parse(readFileSync(join(ref, dir, f), 'utf8')));
const classes = load('classes'), datatypes = load('datatypes'), enums = load('enums'), libraries = load('libraries'), globals = load('globals');

const reflection = JSON.parse(readFileSync(join(root, 'src/scene/reflection/data.json'), 'utf8'));
const classNames = new Set(classes.map((c) => c.name)), dataNames = new Set(datatypes.map((d) => d.name)), enumNames = new Set(enums.map((e) => e.name));

// ---------------------------------------------------------------- readable text
/** `Class.BasePart.Touched|Touched` -> `Touched`, links -> their words. */
const clean = (s) =>
  (s ?? '')
    .replace(/`(?:Class|Datatype|Enum|Global|Library)\.([^`|]+)\|([^`]+)`/g, '`$2`')
    .replace(/`(?:Class|Datatype|Global|Library)\.([^`|]+)`/g, '`$1`')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<Alert[^>]*>|<\/Alert>|<img[^>]*>|<\/?(?:Grid|Tabs|TabItem|figure|figcaption|video|source|br|table|thead|tbody|tr|td|th|ul|li|code|b|i|a|p|div|span)[^>]*>/g, '')
    .replace(/!\[[^\]]*\]/g, '')
    .replace(/([^\n])\n(?=[^\n\-*#|`>\d])/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
const cut = (s, n) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n)) + '…');
const short = (name) => name.replace(/^[^.:]*[.:]/, '');

// ---------------------------------------------------------------- types
const BASIC = {
  boolean: 'boolean', bool: 'boolean', string: 'string', number: 'number', float: 'number', double: 'number', int: 'number', int64: 'number', '()': '()', nil: 'nil', null: 'nil', any: 'any',
  Array: '{any}', Dictionary: '{[any]: any}', Map: '{[any]: any}', table: '{[any]: any}', Tuple: '...any', Variant: 'any', ContentId: 'string', ProtectedString: 'string', BinaryString: 'string',
  Instances: '{Instance}', Objects: '{Instance}', Function: '(...any) -> ...any', function: '(...any) -> ...any', OptionalCoordinateFrame: 'CFrame?', buffer: 'buffer', thread: 'thread', unknown: 'any', Object: 'Object',
  Enum: 'Enum', Enums: 'any', SharedTable: 'SharedTable', Instance: 'Instance', User: 'User',
};
const LUAU_WORDS = new Set(['end', 'function', 'local', 'repeat', 'until', 'then', 'nil', 'and', 'or', 'not', 'in', 'if', 'else', 'elseif', 'for', 'while', 'do', 'return', 'break', 'true', 'false']);
let declared; // names that exist in the definitions file
function ty(t) {
  t = String(t ?? 'any').trim();
  if (t.endsWith('?') && !t.includes('->')) { const x = ty(t.slice(0, -1)); return x === 'any' || x.endsWith('?') || x.startsWith('...') ? x : x.includes('->') ? `(${x})?` : x + '?'; }
  if (t in BASIC) return BASIC[t];
  let m;
  if ((m = /^List<(.+)>$/.exec(t))) return `{${ty(m[1])}}`;
  if ((m = /^Tuple<(.+)>$/.exec(t))) return `...${ty(m[1])}`;
  if ((m = /^(?:Datatype|Class)\.(\w+)$/.exec(t))) return ty(m[1]);
  if ((m = /^Enum\.(\w+)$/.exec(t))) return enumNames.has(m[1]) ? 'Enum' + m[1] : 'any';
  if (declared.has(t)) return t;
  if (enumNames.has(t)) return 'Enum' + t;
  if (/^[\w. |]+$/.test(t) && t.includes('|')) { const p = t.split('|').map((x) => ty(x)); return p.includes('any') ? 'any' : p.join(' | '); }
  return 'any';
}
const pname = (n, i) => { const x = String(n ?? 'arg' + i).replace(/\W/g, '') || 'arg' + i; return LUAU_WORDS.has(x) || /^\d/.test(x) ? '_' + x : x; };
function params(list, self) {
  const out = self ? ['self'] : [];
  // Once a parameter has a default, the ones after it can be left out too.
  let optional = false;
  (list ?? []).forEach((p, i) => {
    const t = ty(p.type);
    if (t.startsWith('...') || p.name === '...') { out.push(t.startsWith('...') ? t : '...' + t); return; }
    if (t === '()') return;
    if (p.default !== null && p.default !== undefined && p.default !== '') optional = true;
    out.push(`${pname(p.name, i)}: ${optional && !t.endsWith('?') && t !== 'any' ? (t.includes('->') || t.includes('|') ? `(${t})?` : t + '?') : t}`);
  });
  return out;
}
const variadicLast = (p) => { const i = p.findIndex((x) => x.startsWith('...')); return i < 0 ? p : p.slice(0, i + 1); };
/** Function types name their arguments but a method declaration's vararg is written ...: T */
const declArgs = (p) => variadicLast(p).map((x) => (x.startsWith('...') ? `...: ${x.slice(3)}` : x)).join(', ');
const typeArgs = (p) => variadicLast(p).join(', ');
function rets(list) {
  const r = (list ?? []).map((x) => ty(x.type)).filter((x) => x !== '()');
  if (!r.length) return '()';
  return r.length === 1 ? (r[0].startsWith('...') ? `(${r[0]})` : r[0]) : `(${variadicLast(r).join(', ')})`;
}
const isOpen = (sec) => !sec || sec === 'None' || (typeof sec === 'object' && (sec.read ?? 'None') === 'None');
const ident = (s) => /^[A-Za-z_]\w*$/.test(s) && !LUAU_WORDS.has(s);

// ---------------------------------------------------------------- roblox.d.luau
declared = new Set([...classNames, ...dataNames].filter((n) => !['Instance', 'Enum', 'Enums', 'EnumItem', 'Object'].includes(n)));
declared.add('EnumItem');
const out = [
  `-- Generated by tools/gen-api.mjs from github.com/Roblox/creator-docs at ${commit} (Studio ${studio}). Do not edit.`,
  '-- API names and signatures come from Roblox\'s documentation, (c) Roblox Corporation, CC-BY-4.0.',
  'declare extern type RBXScriptConnection with', '\tConnected: boolean', '\tfunction Disconnect(self): ()', 'end',
  'declare extern type SharedTable with', 'end',
  'declare extern type EnumItem with', '\tName: string', '\tValue: number', '\tEnumType: Enum', '\tfunction IsA(self, enumName: string): boolean', 'end',
  'declare extern type Enum with', '\tfunction GetEnumItems(self): {any}', '\tfunction FromName(self, name: string): any', '\tfunction FromValue(self, value: number): any', 'end',
  'export type RBXScriptSignal<T... = ...any> = {', '\tWait: (self: RBXScriptSignal<T...>) -> T...,', '\tConnect: (self: RBXScriptSignal<T...>, callback: (T...) -> ()) -> RBXScriptConnection,',
  '\tConnectParallel: (self: RBXScriptSignal<T...>, callback: (T...) -> ()) -> RBXScriptConnection,', '\tOnce: (self: RBXScriptSignal<T...>, callback: (T...) -> ()) -> RBXScriptConnection,', '}',
];
for (const e of enums) {
  out.push(`declare extern type Enum${e.name} extends EnumItem with`, 'end');
  out.push(`declare extern type EnumList${e.name} extends Enum with`);
  for (const i of e.items ?? []) if (ident(String(i.name))) out.push(`\t${i.name}: Enum${e.name}`);
  out.push('end');
}
out.push('declare Enum: {', ...enums.filter((e) => ident(e.name)).map((e) => `\t${e.name}: EnumList${e.name},`), '}');

const OPS = { '*': '__mul', '+': '__add', '-': '__sub', '/': '__div', '//': '__idiv', '==': null };
const HAND_CLASSES = new Set(['Instance', 'Object']);
function member(c, lines, seen) {
  const add = (name, line) => { if (ident(name) && !seen.has(name)) { seen.add(name); lines.push('\t' + line); } };
  for (const p of c.constants ?? []) if (p.name.startsWith(c.name + '.') === false) add(short(p.name), `${short(p.name)}: ${ty(p.type)}`);
  for (const p of c.properties ?? []) if (isOpen(p.security)) add(short(p.name), `${short(p.name)}: ${ty(p.type)}`);
  const overloads = Map.groupBy((c.methods ?? []).filter((m) => isOpen(m.security)), (m) => short(m.name));
  for (const [name, list] of overloads) {
    const m = list[0];
    if (list.length === 1) add(name, `function ${name}(${declArgs(params(m.parameters, true))}): ${rets(m.returns)}`);
    // Several signatures under one name become an intersection, so each of them type-checks.
    else add(name, `${name}: ${[...new Set(list.map((x) => `((${[`self: ${c.name}`, typeArgs(params(x.parameters, false))].filter(Boolean).join(', ')}) -> ${rets(x.returns)})`))].join(' & ')}`);
  }
  for (const e of c.events ?? []) if (isOpen(e.security)) {
    const t = variadicLast((e.parameters ?? []).map((p) => ty(p.type)).filter((x) => x !== '()'));
    add(short(e.name), `${short(e.name)}: RBXScriptSignal<${t.length === 1 ? t[0] : `(${t.join(', ')})`}>`);
  }
  for (const b of c.callbacks ?? []) if (isOpen(b.security)) add(short(b.name), `${short(b.name)}: (${typeArgs(params(b.parameters, false))}) -> ${rets(b.returns)}`);
}
const constructors = [];
for (const d of datatypes) {
  if (['Enum', 'EnumItem', 'Enums', 'Instance', 'RBXScriptSignal', 'RBXScriptConnection', 'SharedTable'].includes(d.name)) continue;
  const lines = [], seen = new Set();
  member(d, lines, seen);
  const ops = {};
  for (const o of d.math_operations ?? []) {
    const mm = OPS[o.operation];
    if (!mm || o.type_a !== d.name) continue;
    (ops[mm] ??= []).push([ty(o.type_b), ty(o.return_type)]);
  }
  if (d.name === 'Vector3' || d.name === 'Vector2') { ops.__mul = [['number', d.name], [d.name, d.name]]; ops.__div = ops.__mul; }
  for (const [mm, v] of Object.entries(ops)) {
    const kinds = [...new Map(v.map((x) => [x.join(), x])).values()];
    if (kinds.length === 1) lines.push(`\tfunction ${mm}(self, other: ${kinds[0][0]}): ${kinds[0][1]}`);
    else lines.push(`\t${mm}: ${kinds.map(([b, r]) => `((self: ${d.name}, other: ${b}) -> ${r})`).join(' & ')}`);
  }
  if (['Vector2', 'Vector3', 'UDim', 'UDim2', 'CFrame'].includes(d.name) && d.name !== 'CFrame') lines.push(`\tfunction __unm(self): ${d.name}`);
  out.push(`declare extern type ${d.name} with`, ...lines, 'end');
  const statics = new Map();
  for (const f of [...(d.constructors ?? []), ...(d.functions ?? [])]) {
    const n = short(f.name);
    if (!ident(n)) continue;
    const sig = `(${typeArgs(params(f.parameters, false))}) -> ${f.returns ? rets(f.returns) : d.name}`;
    (statics.get(n) ?? statics.set(n, []).get(n)).push(sig);
  }
  for (const p of d.constants ?? []) statics.set(short(p.name), ['=' + ty(p.type)]);
  if (statics.size) constructors.push(`declare ${d.name}: {`, ...[...statics].map(([n, s]) => `\t${n}: ${s[0].startsWith('=') ? s[0].slice(1) : [...new Set(s)].map((x) => `(${x})`).join(' & ')},`), '}');
}
// Classes in order, base first.
const byName = new Map(classes.map((c) => [c.name, c]));
const done = new Set();
const emit = (c) => {
  if (done.has(c.name)) return;
  done.add(c.name);
  const base = c.inherits?.[0];
  if (base && byName.has(base)) emit(byName.get(base));
  const lines = [], seen = new Set();
  if (c.name === 'Instance') {
    // Return types that follow the argument are attached in native/luau/analysis.cpp.
    for (const l of [
      // What a parent or child is depends on the open project, so these start as any.
      'Parent: any', 'function Clone(self): Instance', 'function WaitForChild(self, childName: string, timeOut: number?): any', 'function FindFirstChild(self, name: string, recursive: boolean?): any',
    ]) { seen.add(/^(?:function )?(\w+)/.exec(l)[1]); lines.push('\t' + l); }
  }
  member(c, lines, seen);
  out.push(`declare extern type ${c.name}${base ? ` extends ${base}` : ''} with`, ...lines, 'end');
};
void HAND_CLASSES;
classes.forEach(emit);
out.push(...constructors);
out.push(
  'declare Instance: {', '\tnew: (className: string, parent: Instance?) -> Instance,', '\tfromExisting: (existingInstance: Instance) -> Instance,', '}',
  'declare game: DataModel', 'declare workspace: Workspace', 'declare script: LuaSourceContainer', 'declare shared: any', 'declare plugin: Plugin',
  'declare SharedTable: any',
  'declare function wait(seconds: number?): (number, number)', 'declare function delay(delayTime: number?, callback: (...any) -> ()): ()', 'declare function spawn(callback: (...any) -> ()): ()',
  'declare function tick(): number', 'declare function time(): number', 'declare function elapsedTime(): number', 'declare function warn(...: any): ()', 'declare function version(): string', 'declare function UserSettings(): any',
  'declare function settings(): any', 'declare function printidentity(prefix: string?): ()',
  'declare task: {', '\tspawn: <A..., R...>(threadOrFunction: thread | ((A...) -> R...), A...) -> thread,', '\tdefer: <A..., R...>(threadOrFunction: thread | ((A...) -> R...), A...) -> thread,',
  '\tdelay: <A..., R...>(duration: number, threadOrFunction: thread | ((A...) -> R...), A...) -> thread,', '\twait: (duration: number?) -> number,', '\tcancel: (thread: thread) -> (),',
  '\tsynchronize: () -> (),', '\tdesynchronize: () -> (),', '}',
);
mkdirSync(join(root, 'public/luau'), { recursive: true });
writeFileSync(join(root, 'public/luau/roblox.d.luau'), out.join('\n') + '\n');

// ---------------------------------------------------------------- reference pages
const dir = join(root, 'public/reference');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const pages = {}, index = [];
const sigOf = (m, kind) => {
  if (kind === 'property' || kind === 'constant') return ty(m.type).replace(/\bEnum([A-Z]\w*)/g, 'Enum.$1');
  const a = typeArgs(params(m.parameters, false)), r = kind === 'event' ? '' : ` -> ${m.returns ? rets(m.returns) : ''}`;
  return `(${a})${r}`.replace(/\bEnum([A-Z]\w*)/g, 'Enum.$1');
};
function page(d, kind) {
  const name = kind === 'global' ? d.name : d.name;
  const members = [];
  for (const [key, k] of [['constructors', 'constructor'], ['constants', 'constant'], ['properties', 'property'], ['methods', 'method'], ['functions', 'function'], ['events', 'event'], ['callbacks', 'callback']]) {
    for (const m of d[key] ?? []) {
      const row = { k, n: kind === 'global' ? m.name : short(m.name), t: k === 'constructor' ? `(${typeArgs(params(m.parameters, false))}) -> ${d.name}` : sigOf(m, k), s: clean(m.summary) };
      const desc = cut(clean(m.description), 700);
      if (desc && desc !== row.s) row.d = desc;
      if ((m.tags ?? []).includes('Deprecated')) row.x = clean(m.deprecation_message) || 'Deprecated';
      if (!isOpen(m.security)) row.r = typeof m.security === 'string' ? m.security : m.security.read;
      members.push(row);
    }
  }
  if (kind === 'enum') for (const i of d.items ?? []) members.push({ k: 'item', n: String(i.name), t: String(i.value), s: clean(i.summary) });
  const p = { n: name, k: kind, s: clean(d.summary), d: cut(clean(d.description), 2500), m: members };
  if (d.inherits?.length) p.b = d.inherits[0];
  if ((d.tags ?? []).length) p.t = d.tags;
  if (d.deprecation_message) p.x = clean(d.deprecation_message);
  const shard = (kind === 'enum' ? 'enum-' : '') + (/^[a-z]/i.test(name) ? name[0].toLowerCase() : '_');
  (pages[shard] ??= {})[`${kind}:${name}`] = p;
  index.push([kind, name, cut(p.s.replace(/\n+/g, ' '), 140), shard, members.map((m) => m.n).join(' ')]);
}
classes.forEach((c) => page(c, 'class'));
datatypes.forEach((c) => page(c, 'datatype'));
libraries.forEach((c) => page(c, 'library'));
globals.forEach((c) => page(c, 'global'));
enums.forEach((c) => page(c, 'enum'));
for (const [s, p] of Object.entries(pages)) writeFileSync(join(dir, `${s}.json`), JSON.stringify(p));
writeFileSync(join(dir, 'index.json'), JSON.stringify({ source: 'https://github.com/Roblox/creator-docs', commit, studio, license: 'CC-BY-4.0, (c) Roblox Corporation. Shortened and reformatted by StudioR.', entries: index }));
const missing = Object.keys(reflection.classes).filter((c) => !classNames.has(c)).length;
console.log(`${classes.length} classes, ${datatypes.length} datatypes, ${enums.length} enums, ${libraries.length} libraries; ${missing} file-format classes have no public documentation`);

// ---------------------------------------------------------------- member names for the play-test runtime
const members = {};
for (const c of classes) {
  const m = (c.methods ?? []).concat(c.callbacks ?? []).filter((x) => isOpen(x.security)).map((x) => short(x.name));
  const e = (c.events ?? []).filter((x) => isOpen(x.security)).map((x) => short(x.name));
  if (m.length || e.length) members[c.name] = [m, e];
}
writeFileSync(join(root, 'src/preview/members.json'), JSON.stringify(members));

// ---------------------------------------------------------------- property groups for the Properties panel
const groups = {};
for (const c of classes) for (const p of c.properties ?? []) if (p.category) ((groups[c.name] ??= {})[p.category] ??= []).push(short(p.name));
writeFileSync(join(root, 'src/scene/reflection/groups.json'), JSON.stringify(groups));
