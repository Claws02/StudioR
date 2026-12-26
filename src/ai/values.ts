import type { SceneDoc } from '@/scene/doc';
import { classExists, enumItemName, enumItems, isA, type PropInfo, propInfo } from '@/scene/reflection';
import { brickColorByName, brickColorByNumber, hexToRgb, nearestBrickColor, type PropValue, pv, rgbToHex, type Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';

/** An error a tool reports back in words a model (or a person) can act on. */
export class ToolError extends Error {
  constructor(readonly code: string, message: string, readonly hint?: string) { super(message); }
}
const bad = (what: string, want: string) => new ToolError('bad_value', `${what} must be ${want}`);
export function numbers(v: unknown, n: number, what: string): number[] {
  const a = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\s,]+/).filter(Boolean) : typeof v === 'object' && v ? Object.values(v) : null;
  const out = a?.map(Number);
  if (!out || out.length !== n || !out.every(Number.isFinite)) throw bad(what, `${n} numbers, such as [${Array(n).fill(0).join(', ')}]`);
  return out;
}
export function colour(v: unknown, what = 'color'): Vec3 {
  if (typeof v === 'string') { const h = hexToRgb(v); if (h) return h; const b = brickColorByName(v); if (b) return [b[2], b[3], b[4]]; throw bad(what, 'a hex colour such as "#cc3344", a Roblox colour name or [r, g, b]'); }
  const c = numbers(v, 3, what);
  // Models write colours both ways. Whole numbers above 1 can only mean 0 to 255.
  const k = c.every((x) => x >= 0 && x <= 1) && c.some((x) => x % 1 !== 0) ? 255 : c.every((x) => x <= 1) && Math.max(...c) === 1 ? 255 : 1;
  if (c.some((x) => x < 0 || x * k > 255)) throw bad(what, 'between 0 and 255');
  return c.map((x) => Math.round(x * k)) as Vec3;
}
export function enumValue(name: string, v: unknown): number {
  const items = enumItems(name);
  if (typeof v === 'number' && Object.values(items).includes(v)) return v;
  const key = String(v).split('.').pop()!, hit = Object.keys(items).find((k) => k.toLowerCase() === key.toLowerCase().replace(/\s/g, ''));
  if (hit) return items[hit]!;
  const near = Object.keys(items).filter((k) => k.toLowerCase().includes(key.toLowerCase().slice(0, 3)));
  throw new ToolError('bad_value', `Enum.${name} has no item "${key}"`, `Use one of: ${(near.length ? near : Object.keys(items)).slice(0, 24).join(', ')}`);
}

/** Turns plain JSON into the exact value type a property takes. */
export function fromJson(doc: SceneDoc, info: PropInfo, v: unknown): PropValue {
  const w = info.name;
  switch (info.type) {
    case 'string': case 'ProtectedString': case 'ContentId': return pv(info.type, typeof v === 'number' && info.type === 'ContentId' ? `rbxassetid://${v}` : String(v));
    case 'Content': return pv('Content', v ? { uri: /^\d+$/.test(String(v)) ? `rbxassetid://${String(v)}` : String(v) } : null);
    case 'bool': if (typeof v === 'boolean') return pv('bool', v); if (v === 'true' || v === 'false') return pv('bool', v === 'true'); throw bad(w, 'true or false');
    case 'int': case 'float': case 'double': { const n = Number(v); if (v === null || v === '' || !Number.isFinite(n)) throw bad(w, 'a number'); return pv(info.type, info.type === 'int' ? Math.round(n) : n); }
    case 'int64': if (!/^-?\d+$/.test(String(v))) throw bad(w, 'a whole number'); return pv('int64', String(v));
    case 'token': return pv('token', enumValue(info.enumName ?? '', v));
    case 'BrickColor': { if (typeof v === 'number') return pv('BrickColor', brickColorByNumber(v)[1]); const b = typeof v === 'string' ? brickColorByName(v) : undefined; return pv('BrickColor', b ? b[1] : nearestBrickColor(colour(v, w))); }
    case 'Color3uint8': return pv('Color3uint8', colour(v, w));
    case 'Color3': { const c = colour(v, w); return pv('Color3', [c[0] / 255, c[1] / 255, c[2] / 255]); }
    case 'Vector3': return pv('Vector3', numbers(v, 3, w) as Vec3);
    case 'Vector2': return pv('Vector2', numbers(v, 2, w) as [number, number]);
    case 'UDim': return pv('UDim', numbers(v, 2, w) as [number, number]);
    case 'UDim2': { const a = Array.isArray(v) && v.length === 2 && v.every(Array.isArray) ? v.flat() : v; return pv('UDim2', numbers(a, 4, w) as [number, number, number, number]); }
    case 'NumberRange': return typeof v === 'number' ? pv('NumberRange', [v, v]) : pv('NumberRange', numbers(v, 2, w) as [number, number]);
    case 'Rect': return pv('Rect', numbers(v, 4, w) as [number, number, number, number]);
    case 'CFrame': {
      if (Array.isArray(v) && v.length === 12) return pv('CFrame', numbers(v, 12, w) as never);
      if (v && typeof v === 'object' && !Array.isArray(v) && 'position' in v) { const o = v as { position: unknown; rotation?: unknown }; return pv('CFrame', M.roundCF(M.fromOrientation(numbers(o.position, 3, w) as Vec3, o.rotation ? (numbers(o.rotation, 3, w) as Vec3) : [0, 0, 0]))); }
      return pv('CFrame', M.at(numbers(v, 3, w) as Vec3));
    }
    case 'Ref': { if (v === null) return pv('Ref', null); return pv('Ref', findNode(doc, v).id); }
    case 'Font': { const cur = { family: 'rbxasset://fonts/families/GothamSSm.json', weight: 400, style: 'Normal' as const, cached: '' }; if (typeof v === 'string') return pv('Font', { ...cur, family: v.startsWith('rbx') ? v : `rbxasset://fonts/families/${v}.json` }); break; }
    case 'NumberSequence': { if (typeof v === 'number') return pv('NumberSequence', [[0, v, 0], [1, v, 0]]); if (Array.isArray(v) && v.length >= 2) return pv('NumberSequence', v.every((x) => typeof x === 'number') ? v.map((x: number, i) => [i / (v.length - 1), x, 0] as Vec3) : v.map((k) => { const [t, x] = numbers(k, 2, w); return [t!, x!, 0] as Vec3; })); break; }
    case 'ColorSequence': { const list = Array.isArray(v) && (typeof v[0] === 'string' || Array.isArray(v[0])) ? v : [v, v]; return pv('ColorSequence', list.map((c, i) => { const [r, g, b] = colour(c, w); return [i / Math.max(1, list.length - 1), r / 255, g / 255, b / 255, 0] as [number, number, number, number, number]; })); }
    default:
  }
  throw new ToolError('unsupported_type', `${w} holds a ${info.type}, which this tool cannot set`);
}
const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** A short, readable form for results. */
export function toJson(doc: SceneDoc, v: PropValue, info?: PropInfo | null): unknown {
  switch (v.t) {
    case 'token': return (info?.enumName && enumItemName(info.enumName, v.v)) ?? v.v;
    case 'Color3uint8': return rgbToHex(v.v);
    case 'Color3': return rgbToHex([v.v[0] * 255, v.v[1] * 255, v.v[2] * 255]);
    case 'BrickColor': return brickColorByNumber(v.v)[0];
    case 'CFrame': return { position: v.v.slice(0, 3).map(r3), rotation: M.toOrientation(v.v).map(r3) };
    case 'Ref': return v.v && doc.has(v.v) ? doc.path(v.v) : null;
    case 'float': case 'double': return r3(v.v);
    case 'Vector3': case 'Vector2': case 'UDim2': case 'UDim': return (v.v as number[]).map(r3);
    case 'ProtectedString': return `${v.v.split('\n').length} lines`;
    case 'BinaryString': case 'SharedString': return `${Math.round((v.v.length * 3) / 4)} bytes`;
    default: return v.v;
  }
}

/** Finds an instance by id or path, and says what is near when it is not there. */
export function findNode(doc: SceneDoc, ref: unknown) {
  if (typeof ref !== 'string' || !ref.trim()) throw new ToolError('bad_reference', 'Give the instance as a path such as "Workspace.Map.Door", or its id');
  const n = doc.get(ref) ?? doc.find(ref) ?? doc.find(ref.replace(/^game\./, '').replace(/:GetService\("(\w+)"\)/, '$1'));
  if (n) return n;
  const last = ref.split(/[./]/).pop()!.toLowerCase(), near: string[] = [];
  for (const x of doc.all()) if (x.parent && near.length < 5 && x.name.toLowerCase().includes(last)) near.push(doc.path(x.id));
  throw new ToolError('not_found', `There is no instance at "${ref}"`, near.length ? `Did you mean ${near.join(' or ')}?` : 'Use search_project or inspect_hierarchy to see what exists');
}
/** One property, checked against Roblox's own class database. Accepts Position and Orientation, which are really parts of CFrame. */
export function setChecked(doc: SceneDoc, id: string, name: string, v: unknown) {
  const n = doc.need(id);
  if (name === 'Name') { doc.rename(id, String(v)); return; }
  if (name === 'Parent') { doc.move(id, findNode(doc, v).id); return; }
  if (isA(n.cls, 'BasePart') && (name === 'Position' || name === 'Orientation' || name === 'Rotation')) {
    const cf = (doc.prop(id, 'CFrame')?.v ?? M.identity()) as Parameters<typeof M.pos>[0], a = numbers(v, 3, name) as Vec3;
    doc.setProp(id, 'CFrame', pv('CFrame', M.roundCF(name === 'Position' ? M.withPos(cf, a) : M.fromOrientation(M.pos(cf), a))));
    return;
  }
  if (!classExists(n.cls)) throw new ToolError('unknown_class', `${n.cls} is newer than StudioR's class list, so its properties cannot be checked`);
  const info = propInfo(n.cls, name);
  if (!info) throw new ToolError('no_such_property', `${n.cls} has no property "${name}"`, 'Use describe_class to list its properties');
  if (info.readOnly) throw new ToolError('read_only', `${n.cls}.${name} is read-only`);
  const value = fromJson(doc, info, v);
  if (name === 'Size' && value.t === 'Vector3' && value.v.some((x) => x <= 0 || x > 2048)) throw new ToolError('bad_value', 'Size must be above 0 and at most 2048 studs on each axis');
  doc.setProp(id, info.name, value);
}
