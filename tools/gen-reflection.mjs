// Builds src/scene/reflection/data.json from rbx-dom's reflection database (MIT).
// Usage: node tools/gen-reflection.mjs <path to rbx_dom_lua/src/database.json>
import { readFileSync, writeFileSync } from 'node:fs';

const src = JSON.parse(readFileSync(process.argv[2], 'utf8'));

// rbx-dom type names -> StudioR value types
const TYPE = {
  Bool: 'bool', Int32: 'int', Int64: 'int64', Float32: 'float', Float64: 'double', String: 'string',
  BinaryString: 'BinaryString', SharedString: 'SharedString', NetAssetRef: 'NetAssetRef', ContentId: 'ContentId',
  Content: 'Content', Color3: 'Color3', Color3uint8: 'Color3uint8', Vector2: 'Vector2', Vector3: 'Vector3',
  Vector3int16: 'Vector3int16', CFrame: 'CFrame', OptionalCFrame: 'OptionalCFrame', UDim: 'UDim', UDim2: 'UDim2',
  Ray: 'Ray', Rect: 'Rect', NumberRange: 'NumberRange', NumberSequence: 'NumberSequence', ColorSequence: 'ColorSequence',
  PhysicalProperties: 'PhysicalProperties', Font: 'Font', Ref: 'Ref', BrickColor: 'BrickColor', Axes: 'Axes', Faces: 'Faces',
  UniqueId: 'UniqueId', SecurityCapabilities: 'SecurityCapabilities', AssetContentMap: 'AssetContentMap', Tags: 'Tags',
  Attributes: 'Attributes', MaterialColors: 'BinaryString',
};
const unknown = new Set();
const typeOf = (dt) => {
  if (dt.Enum) return 'token:' + dt.Enum;
  const t = TYPE[dt.Value];
  if (!t) unknown.add(dt.Value);
  return t ?? '?' + dt.Value;
};

const num = (x) => (typeof x === 'number' ? Math.fround(x) === x ? x : +x.toPrecision(9) : x === null ? 0 : x === 'INF' || x === 'Infinity' ? 1e999 : x);
function value(v, type) {
  const [[k, x]] = Object.entries(v);
  switch (k) {
    case 'Bool': case 'Int32': case 'BrickColor': case 'Enum': return x;
    case 'Float32': case 'Float64': return typeof x === 'string' ? x : num(x);
    case 'Int64': case 'SecurityCapabilities': return String(x);
    case 'String': case 'ContentId': return x;
    case 'BinaryString': case 'SharedString': case 'NetAssetRef': return typeof x === 'string' ? x : '';
    case 'Vector2': case 'Vector3': case 'Color3': case 'Color3uint8': case 'Vector3int16': return x.map(num);
    case 'CFrame': return [...x.position, ...x.orientation.flat()].map(num);
    case 'OptionalCFrame': return x ? [...x.position, ...x.orientation.flat()].map(num) : null;
    case 'UDim': return x.map(num);
    case 'UDim2': return x.flat().map(num);
    case 'Rect': return x.flat().map(num);
    case 'NumberRange': return x.map(num);
    case 'NumberSequence': return x.keypoints.map((p) => [p.time, p.value, p.envelope].map(num));
    case 'ColorSequence': return x.keypoints.map((p) => [p.time, ...p.color, 0].map(num));
    case 'PhysicalProperties': return x === 'Default' ? null : [x.density, x.friction, x.elasticity, x.frictionWeight, x.elasticityWeight, x.acousticAbsorption ?? 1].map(num);
    case 'Font': return { family: x.family, weight: typeof x.weight === 'number' ? x.weight : FONTW[x.weight] ?? 400, style: x.style === 'Italic' ? 'Italic' : 'Normal', cached: x.cachedFaceId ?? '' };
    case 'Axes': return ['X', 'Y', 'Z'].reduce((a, n, i) => a | (x.includes(n) ? 1 << i : 0), 0);
    case 'Faces': return ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'].reduce((a, n, i) => a | (x.includes(n) ? 1 << i : 0), 0);
    case 'Ray': return [...x.origin, ...x.direction].map(num);
    case 'Content': return typeof x === 'string' ? (x === 'None' || x === '' ? null : { uri: x }) : x?.Uri ? { uri: x.Uri } : null;
    case 'Tags': case 'Attributes': case 'MaterialColors': case 'UniqueId': case 'AssetContentMap': return undefined;
    case 'Ref': return null;
    default: unknown.add('default:' + k + ':' + type); return undefined;
  }
}
const FONTW = { Thin: 100, ExtraLight: 200, Light: 300, Regular: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Heavy: 900 };

const classes = {};
for (const [name, c] of Object.entries(src.Classes)) {
  const props = {};
  for (const [pn, p] of Object.entries(c.Properties)) {
    const type = typeOf(p.DataType);
    if (p.Kind.Alias) { props[pn] = [type, 'a', p.Kind.Alias.AliasFor]; continue; }
    const s = p.Kind.Canonical.Serialization;
    let kind = 's', extra;
    if (s === 'DoesNotSerialize') kind = 'n';
    else if (s?.SerializesAs) { kind = 'as'; extra = s.SerializesAs; }
    else if (s?.Migrate) { kind = 'm'; extra = s.Migrate.To; }
    let flags = '';
    if (p.Tags.includes('Hidden')) flags += 'h';
    if (p.Tags.includes('Deprecated')) flags += 'd';
    if (p.Tags.includes('ReadOnly') || p.Scriptability === 'Read') flags += 'r';
    if (p.Scriptability === 'None' || p.Tags.includes('NotScriptable')) flags += 'x';
    if (p.Tags.includes('NotReplicated')) flags += 'l';
    const row = [type, kind];
    if (extra || flags) row.push(extra ?? 0);
    if (flags) row.push(flags);
    props[pn] = row;
  }
  const flags = (c.Tags.includes('NotCreatable') ? 'c' : '') + (c.Tags.includes('Service') ? 's' : '') + (c.Tags.includes('Deprecated') ? 'd' : '') + (c.Tags.includes('NotBrowsable') ? 'b' : '');
  const defaults = {};
  for (const [pn, v] of Object.entries(c.DefaultProperties ?? {})) {
    const out = value(v, pn);
    if (out !== undefined) defaults[pn] = out;
  }
  classes[name] = { s: c.Superclass ?? 0, f: flags, p: props, d: defaults };
}
// Keep only defaults that differ from what the superclass already says.
const inherited = (n, p) => { for (let c = classes[n]?.s; c; c = classes[c]?.s) if (p in classes[c].d) return classes[c].d[p]; };
const order = []; const seen = new Set();
const visit = (n) => { if (!n || seen.has(n)) return; seen.add(n); order.push(n); visit(classes[n]?.s); };
Object.keys(classes).forEach(visit);
const copy = structuredClone(classes);
for (const n of Object.keys(classes)) for (const p of Object.keys(classes[n].d)) {
  let same = false;
  for (let c = copy[n].s; c; c = copy[c]?.s) if (p in copy[c].d) { same = JSON.stringify(copy[c].d[p]) === JSON.stringify(copy[n].d[p]); break; }
  if (same) delete classes[n].d[p];
}
void inherited;
const enums = Object.fromEntries(Object.entries(src.Enums).map(([n, e]) => [n, e.items]));
const out = { version: src.Version.join('.'), source: 'rojo-rbx/rbx-dom rbx_dom_lua/src/database.json (MIT)', classes, enums };
writeFileSync(new URL('../src/scene/reflection/data.json', import.meta.url), JSON.stringify(out, (_, v) => (v === Infinity ? 'INF' : v)));
console.log(Object.keys(classes).length, 'classes', Object.keys(enums).length, 'enums', unknown.size ? 'unmapped: ' + [...unknown].join(', ') : '');
