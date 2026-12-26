import type { Node, SceneDoc } from '@/scene/doc';
import { classExists, classNames, isA, isCreatable, isDeprecated, propInfo, propsOf } from '@/scene/reflection';
import { type CFrameArray, type Props, pv, type Vec3 } from '@/scene/values/types';
import { isScript, scriptsOf, sourceOf } from '@/scripting/project';
import * as M from '@/shared/cframe';
import { designFromText, type GameDesign, mergeDesign } from './design';
import { humanoid, landscape, part, PROP_KINDS, type PropKind, PROPS, random, source } from './kits/build';
import { luau, type SystemName } from './kits/game';
import { compatibility, type CompatReport } from './report';
import { colour, enumValue, findNode, fromJson, numbers, setChecked, toJson, ToolError } from './values';

/** The controlled tools an AI (or the person) uses to change a project. Every call is checked, logged and undoable. */
export interface Schema { type: 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'any'; description?: string; enum?: readonly string[]; items?: Schema; properties?: Record<string, Schema>; required?: string[]; minimum?: number; maximum?: number; maxLength?: number }
export type Risk = 'read' | 'edit' | 'destructive' | 'publish';
export interface ScriptProblem { path: string; line: number; severity: 'error' | 'warning'; message: string }
export interface PlayReport { seconds: number; errors: string[]; warnings: string[]; printed: string[]; grounded: boolean }
export interface ToolContext {
  doc: SceneDoc;
  /** Who is acting, shown in the history. */
  source: string;
  /** Ids this run created itself: removing those needs no permission. */
  made: Set<string>;
  approve(request: { tool: string; title: string; detail: string }): Promise<boolean>;
  validate(): Promise<ScriptProblem[]>;
  playTest?(seconds: number): Promise<PlayReport>;
  exportPlace?(format: 'rbxl' | 'rbxlx'): { name: string; bytes: number; notes: string[] };
  publish?(note: string): Promise<{ version: string; url: string }>;
  docs?(query: string): Promise<unknown>;
  checkpoint?(label: string): Promise<void>;
}
export interface ToolResult { ok: boolean; data?: unknown; error?: { code: string; message: string; hint?: string } }
export interface LogEntry { at: number; by: string; tool: string; args: unknown; result: ToolResult; ms: number }
interface Tool { name: string; description: string; params: Schema; risk: Risk; run(c: ToolContext, a: Record<string, never>): unknown }

const S = (description: string, more: Partial<Schema> = {}): Schema => ({ type: 'string', description, ...more });
const N = (description: string, more: Partial<Schema> = {}): Schema => ({ type: 'number', description, ...more });
const V3 = (description: string): Schema => ({ type: 'array', description, items: { type: 'number' } });
const O = (properties: Record<string, Schema>, required: string[] = []): Schema => ({ type: 'object', properties, required });
const PARENT = S('Path of the parent, such as "Workspace" or "Workspace.Map". Defaults to a sensible place.');
const TARGET = S('Path such as "Workspace.Map.Door", or the id a tool returned');
const COLOR: Schema = { type: 'any', description: 'Colour as "#rrggbb", a Roblox colour name or [r, g, b]' };

/** Checks arguments against a tool's schema before anything runs. Returns every problem, not only the first. */
export function checkArgs(s: Schema, v: unknown, at = ''): string[] {
  const here = at || 'arguments';
  if (s.type === 'any') return [];
  if (s.type === 'array') return Array.isArray(v) ? (s.items ? v.flatMap((x, i) => checkArgs(s.items!, x, `${here}[${i}]`)) : []) : [`${here} must be a list`];
  if (s.type === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return [`${here} must be an object`];
    const o = v as Record<string, unknown>, out = (s.required ?? []).filter((k) => o[k] === undefined || o[k] === '').map((k) => `${at ? at + '.' : ''}${k} is required`);
    if (s.properties) for (const [k, x] of Object.entries(o)) { const p = s.properties[k]; if (!p) out.push(`${at ? at + '.' : ''}${k} is not an argument. Known: ${Object.keys(s.properties).join(', ')}`); else if (x !== undefined && x !== null) out.push(...checkArgs(p, x, `${at ? at + '.' : ''}${k}`)); }
    return out;
  }
  if (s.type === 'string') return typeof v !== 'string' ? [`${here} must be text`] : s.enum && !s.enum.includes(v) ? [`${here} must be one of ${s.enum.join(', ')}`] : s.maxLength && v.length > s.maxLength ? [`${here} is longer than ${s.maxLength} characters`] : [];
  if (s.type === 'boolean') return typeof v === 'boolean' ? [] : [`${here} must be true or false`];
  if (typeof v !== 'number' || !Number.isFinite(v)) return [`${here} must be a number`];
  if (s.type === 'integer' && !Number.isInteger(v)) return [`${here} must be a whole number`];
  if (s.minimum !== undefined && v < s.minimum) return [`${here} must be at least ${s.minimum}`];
  if (s.maximum !== undefined && v > s.maximum) return [`${here} must be at most ${s.maximum}`];
  return [];
}

const brief = (c: ToolContext, n: Node) => ({ id: n.id, class: n.cls, path: c.doc.path(n.id) });
const parentOf = (c: ToolContext, v: unknown, fallback: string) => {
  if (v !== undefined && v !== null && v !== '') return findNode(c.doc, v).id;
  return c.doc.service(fallback)?.id ?? c.doc.create(fallback, 'root');
};
const add = (c: ToolContext, id: string) => { for (const n of c.doc.walk(id)) c.made.add(n.id); return brief(c, c.doc.need(id)); };
const partsOf = (c: ToolContext, id: string) => [...c.doc.walk(id)].filter((n) => isA(n.cls, 'BasePart') && n.cls !== 'Terrain');
function transform(c: ToolContext, id: string, by: CFrameArray) { for (const p of partsOf(c, id)) c.doc.setProp(p.id, 'CFrame', pv('CFrame', M.roundCF(M.mul(by, (c.doc.prop(p.id, 'CFrame')?.v ?? M.identity()) as CFrameArray)))); }
function pivot(c: ToolContext, id: string): CFrameArray {
  const n = c.doc.need(id);
  if (isA(n.cls, 'BasePart')) return (c.doc.prop(id, 'CFrame')?.v ?? M.identity()) as CFrameArray;
  const main = n.props.PrimaryPart?.v as string | undefined;
  if (main && c.doc.has(main)) return (c.doc.prop(main, 'CFrame')?.v ?? M.identity()) as CFrameArray;
  const ps = partsOf(c, id);
  if (!ps.length) throw new ToolError('nothing_to_move', `${c.doc.path(id)} has no parts in it`);
  let lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of ps) { const cf = (c.doc.prop(p.id, 'CFrame')?.v ?? M.identity()) as CFrameArray, h = M.halfExtents(cf, (c.doc.prop(p.id, 'Size')?.v ?? [4, 1, 2]) as Vec3); lo = lo.map((x, i) => Math.min(x, cf[i]! - h[i]!)) as Vec3; hi = hi.map((x, i) => Math.max(x, cf[i]! + h[i]!)) as Vec3; }
  return M.at(M.scale(M.add(lo, hi), 0.5));
}
function applyProps(c: ToolContext, id: string, props: unknown) {
  if (!props || typeof props !== 'object') return;
  const order = Object.entries(props as Record<string, unknown>), bad: string[] = [];
  for (const [k, v] of order) try { setChecked(c.doc, id, k, v); } catch (e) { if (e instanceof ToolError) bad.push(`${k}: ${e.message}${e.hint ? ` (${e.hint})` : ''}`); else throw e; }
  if (bad.length) throw new ToolError('bad_properties', bad.join('; '));
}
const SHAPES = ['Block', 'Ball', 'Cylinder', 'Wedge', 'CornerWedge', 'Truss'] as const;
const SCRIPT_CLASSES = ['Script', 'LocalScript', 'ModuleScript'] as const;
const GUI_ROOTS = ['ScreenGui', 'BillboardGui', 'SurfaceGui'];
const SYSTEMS: SystemName[] = ['PlayerData', 'Gathering', 'Crafting', 'Hunger', 'Weather', 'Enemies', 'Exploration', 'Coins', 'Shop', 'Checkpoints'];
interface GuiSpec { class: string; name?: string; properties?: Record<string, unknown>; children?: GuiSpec[] }

function addScript(c: ToolContext, cls: string, a: { name: string; source: string; parent?: string }) {
  const parent = parentOf(c, a.parent, cls === 'LocalScript' ? 'StarterPlayer' : cls === 'ModuleScript' ? 'ReplicatedStorage' : 'ServerScriptService');
  let into = parent;
  if (cls === 'LocalScript' && c.doc.need(parent).cls === 'StarterPlayer') into = c.doc.children(parent).find((n) => n.cls === 'StarterPlayerScripts')?.id ?? c.doc.create('StarterPlayerScripts', parent);
  const where = c.doc.path(into);
  if (cls === 'LocalScript' && /^(ServerScriptService|ServerStorage|Workspace|ReplicatedStorage)\b/.test(where)) throw new ToolError('wrong_place', `A LocalScript does not run in ${where}`, 'Put it in StarterPlayer.StarterPlayerScripts, StarterGui or StarterPack');
  if (cls === 'Script' && /^(StarterGui|StarterPlayer|ReplicatedStorage|ReplicatedFirst)\b/.test(where)) throw new ToolError('wrong_place', `A server Script does not run in ${where}`, 'Put it in ServerScriptService, or use a LocalScript');
  if (c.doc.childNamed(into, a.name)) throw new ToolError('exists', `${where}.${a.name} already exists`, 'Use edit_script to change it, or choose another name');
  return add(c, c.doc.create(cls, into, { name: a.name, props: { Source: source(a.source) } }));
}
function guiTree(c: ToolContext, parent: string, g: GuiSpec, depth = 0): string {
  if (depth > 12) throw new ToolError('too_deep', 'The interface is nested more than 12 levels deep');
  if (!classExists(g.class) || !isCreatable(g.class) || !(isA(g.class, 'GuiBase') || isA(g.class, 'UIBase') || isScript(g.class))) throw new ToolError('bad_class', `"${g.class}" is not an interface class`, 'Use Frame, TextLabel, TextButton, ImageLabel, ScrollingFrame, UIListLayout, UICorner and similar');
  const id = c.doc.create(g.class, parent, { name: g.name ?? g.class });
  applyProps(c, id, g.properties);
  for (const k of g.children ?? []) guiTree(c, id, k, depth + 1);
  return id;
}

const define = <A extends object>(name: string, risk: Risk, description: string, params: Schema, run: (c: ToolContext, a: A) => unknown): Tool => ({ name, risk, description, params, run: run as unknown as Tool['run'] });
export const TOOLS: Tool[] = [
  define<{ parent?: string; name?: string; shape?: string; size?: Vec3; position?: Vec3; rotation?: Vec3; color?: unknown; material?: string; anchored?: boolean; properties?: unknown }>('create_part', 'edit', 'Adds a part to the world. Sizes and positions are in studs; a player is about 5 studs tall. The position is the centre of the part.',
    O({ name: S('Name'), shape: S('Shape', { enum: SHAPES }), size: V3('[x, y, z] in studs'), position: V3('[x, y, z] of the centre'), rotation: V3('[x, y, z] in degrees'), color: COLOR, material: S('A Roblox material, such as Wood, Grass, Neon, Slate'), anchored: { type: 'boolean', description: 'True keeps it still. Default true.' }, parent: PARENT, properties: { type: 'object', description: 'Any other properties by name' } }, ['size', 'position']), (c, a) => {
      const shape = a.shape ?? 'Block', cls = shape === 'Wedge' ? 'WedgePart' : shape === 'CornerWedge' ? 'CornerWedgePart' : shape === 'Truss' ? 'TrussPart' : 'Part', size = numbers(a.size, 3, 'size') as Vec3;
      if (size.some((x) => x <= 0 || x > 2048)) throw new ToolError('bad_value', 'Each side must be above 0 and at most 2048 studs');
      const id = c.doc.create(cls, parentOf(c, a.parent, 'Workspace'), { name: a.name ?? cls, props: { Size: pv('Vector3', size), CFrame: pv('CFrame', M.roundCF(M.fromOrientation(numbers(a.position, 3, 'position') as Vec3, a.rotation ? (numbers(a.rotation, 3, 'rotation') as Vec3) : [0, 0, 0]))), Anchored: pv('bool', a.anchored ?? true), Color: pv('Color3uint8', a.color ? colour(a.color) : [163, 162, 165]), Material: pv('token', enumValue('Material', a.material ?? 'Plastic')), TopSurface: pv('token', 0), BottomSurface: pv('token', 0), ...(shape === 'Ball' || shape === 'Cylinder' ? { Shape: pv('token', shape === 'Ball' ? 0 : 2) } : {}) } });
      applyProps(c, id, a.properties);
      return add(c, id);
    }),
  define<{ name: string; parent?: string; objects?: string[] }>('create_model', 'edit', 'Makes a Model, and moves existing objects into it if you list them.', O({ name: S('Name'), parent: PARENT, objects: { type: 'array', items: TARGET, description: 'Objects to group' } }, ['name']), (c, a) => { const ids = (a.objects ?? []).map((o) => findNode(c.doc, o).id), id = c.doc.create('Model', parentOf(c, a.parent, 'Workspace'), { name: a.name }); for (const o of c.doc.topmost(ids)) c.doc.move(o, id); return add(c, id); }),
  define<{ name: string; parent?: string }>('create_folder', 'edit', 'Makes a Folder to keep things tidy.', O({ name: S('Name'), parent: PARENT }, ['name']), (c, a) => add(c, c.doc.create('Folder', parentOf(c, a.parent, 'Workspace'), { name: a.name }))),
  define<{ class: string; parent: string; name?: string; properties?: unknown }>('create_instance', 'edit', 'Makes any other Roblox class: Attachment, WeldConstraint, Motor6D, HingeConstraint, Decal, Texture, ParticleEmitter, Sound, RemoteEvent, IntValue and so on.', O({ class: S('Class name'), parent: TARGET, name: S('Name'), properties: { type: 'object', description: 'Properties by name' } }, ['class', 'parent']), (c, a) => {
    if (!classExists(a.class)) throw new ToolError('unknown_class', `Roblox has no class "${a.class}"`, `Similar: ${classNames().filter((n) => n.toLowerCase().includes(a.class.toLowerCase().slice(0, 5))).slice(0, 6).join(', ') || 'none'}`);
    if (!isCreatable(a.class)) throw new ToolError('not_creatable', `${a.class} cannot be created by hand`);
    if (isScript(a.class)) throw new ToolError('wrong_tool', 'Use create_script or create_module for scripts');
    const id = c.doc.create(a.class, findNode(c.doc, a.parent).id, { name: a.name ?? a.class });
    applyProps(c, id, a.properties);
    return { ...add(c, id), ...(isDeprecated(a.class) ? { note: `${a.class} is deprecated in Roblox` } : {}) };
  }),
  define<{ target: string }>('delete_object', 'destructive', 'Deletes an object and everything inside it. Things you did not make yourself need the person\'s permission.', O({ target: TARGET }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target);
    if (!n.parent || c.doc.need(n.parent).cls === 'DataModel') throw new ToolError('protected', `${n.name} is a service and cannot be deleted`);
    const count = [...c.doc.walk(n.id)].length, path = c.doc.path(n.id);
    c.doc.remove(n.id);
    return { deleted: path, instances: count };
  }),
  define<{ target: string; count?: number; offset?: Vec3; name?: string }>('duplicate_object', 'edit', 'Copies an object, spacing the copies by an offset.', O({ target: TARGET, count: { type: 'integer', description: 'How many copies', minimum: 1, maximum: 100 }, offset: V3('[x, y, z] added for each copy'), name: S('Name for the copies') }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target), off = a.offset ? (numbers(a.offset, 3, 'offset') as Vec3) : ([0, 0, 0] as Vec3), size = [...c.doc.walk(n.id)].length;
    if (size * (a.count ?? 1) > 5000) throw new ToolError('too_many', 'That would add more than 5000 instances');
    return Array.from({ length: a.count ?? 1 }, (_, i) => { const id = c.doc.paste(c.doc.copyNodes([n.id]), n.parent!)[0]!; if (a.name) c.doc.rename(id, a.name); if (partsOf(c, id).length) transform(c, id, M.at(M.scale(off, i + 1))); return add(c, id); });
  }),
  define<{ target: string; position?: Vec3; by?: Vec3; parent?: string }>('move_object', 'edit', 'Moves an object to a position, by an offset, or under another parent.', O({ target: TARGET, position: V3('New centre'), by: V3('Offset in studs'), parent: S('New parent') }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target);
    if (!a.position && !a.by && !a.parent) throw new ToolError('bad_arguments', 'Give position, by or parent');
    if (a.parent) c.doc.move(n.id, findNode(c.doc, a.parent).id);
    if (a.position || a.by) transform(c, n.id, M.at(a.position ? M.sub(numbers(a.position, 3, 'position') as Vec3, M.pos(pivot(c, n.id))) : (numbers(a.by, 3, 'by') as Vec3)));
    return { ...brief(c, c.doc.need(n.id)), ...(a.position || a.by ? { position: M.pos(pivot(c, n.id)) } : {}) };
  }),
  define<{ target: string; rotation?: Vec3; by?: Vec3 }>('rotate_object', 'edit', 'Turns an object around its own centre, to an orientation or by an amount, in degrees.', O({ target: TARGET, rotation: V3('New [x, y, z] orientation'), by: V3('Turn by [x, y, z]') }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target), now = pivot(c, n.id);
    if (!a.rotation && !a.by) throw new ToolError('bad_arguments', 'Give rotation or by');
    const next = a.rotation ? M.fromOrientation(M.pos(now), numbers(a.rotation, 3, 'rotation') as Vec3) : M.mul(now, M.fromOrientation([0, 0, 0], numbers(a.by, 3, 'by') as Vec3));
    transform(c, n.id, M.mul(next, M.inverse(now)));
    return { ...brief(c, n), rotation: M.toOrientation(pivot(c, n.id)).map((x) => Math.round(x * 100) / 100 + 0) };
  }),
  define<{ target: string; size?: Vec3; factor?: number }>('scale_object', 'edit', 'Resizes a part to a size, or a whole object by a factor.', O({ target: TARGET, size: V3('New size of one part'), factor: N('Multiply the whole object by this', { minimum: 0.01, maximum: 100 }) }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target);
    if (a.size) { if (!isA(n.cls, 'BasePart')) throw new ToolError('bad_arguments', 'size works on one part. Use factor for a model'); setChecked(c.doc, n.id, 'Size', a.size); return brief(c, n); }
    if (!a.factor) throw new ToolError('bad_arguments', 'Give size or factor');
    const o = M.pos(pivot(c, n.id)), k = a.factor;
    for (const p of partsOf(c, n.id)) { const cf = c.doc.prop(p.id, 'CFrame')!.v as CFrameArray, s = c.doc.prop(p.id, 'Size')!.v as Vec3; c.doc.setProps(p.id, { Size: pv('Vector3', M.scale(s, k)), CFrame: pv('CFrame', M.withPos(cf, M.add(o, M.scale(M.sub(M.pos(cf), o), k)))) }); }
    return brief(c, n);
  }),
  define<{ target: string; name?: string; value?: unknown; properties?: Record<string, unknown> }>('set_property', 'edit', 'Sets one property (name and value) or several (properties). Colours are "#rrggbb", vectors are lists, enums are item names.', O({ target: TARGET, name: S('Property name'), value: { type: 'any', description: 'New value' }, properties: { type: 'object', description: 'Several properties by name' } }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target), all = { ...a.properties, ...(a.name ? { [a.name]: a.value } : {}) };
    if (!Object.keys(all).length) throw new ToolError('bad_arguments', 'Give name and value, or properties');
    applyProps(c, n.id, all);
    return { ...brief(c, c.doc.need(n.id)), now: Object.fromEntries(Object.keys(all).filter((k) => c.doc.need(n.id).props[k]).map((k) => [k, toJson(c.doc, c.doc.need(n.id).props[k]!, propInfo(n.cls, k))])) };
  }),
  define<{ target: string; attributes?: Record<string, unknown>; tags?: string[] }>('set_attributes', 'edit', 'Sets attributes and CollectionService tags, which the ready-made systems look for.', O({ target: TARGET, attributes: { type: 'object', description: 'Text, number, true/false or [x, y, z]; null removes one' }, tags: { type: 'array', items: { type: 'string' }, description: 'The full new list of tags' } }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target), set: Record<string, Props[string] | null> = {};
    for (const [k, v] of Object.entries(a.attributes ?? {})) { if (!/^[\w\-./]{1,100}$/.test(k)) throw new ToolError('bad_value', `"${k}" is not a valid attribute name`); set[k] = v === null ? null : typeof v === 'string' ? pv('string', v) : typeof v === 'number' ? pv('double', v) : typeof v === 'boolean' ? pv('bool', v) : pv('Vector3', numbers(v, 3, k) as Vec3); }
    if (Object.keys(set).length) c.doc.setAttrs(n.id, set);
    if (a.tags) c.doc.setTags(n.id, a.tags);
    return brief(c, n);
  }),
  define<{ name: string; source: string; class?: string; parent?: string }>('create_script', 'edit', 'Adds a Script (server) or LocalScript (player\'s device). Follow with run_luau_validation.', O({ name: S('Name'), source: S('The whole Luau source', { maxLength: 200000 }), class: S('Which kind', { enum: ['Script', 'LocalScript'] }), parent: PARENT }, ['name', 'source']), (c, a) => addScript(c, a.class ?? 'Script', a)),
  define<{ name: string; source: string; parent?: string }>('create_module', 'edit', 'Adds a ModuleScript that other scripts require. It must return exactly one value.', O({ name: S('Name'), source: S('The whole Luau source', { maxLength: 200000 }), parent: PARENT }, ['name', 'source']), (c, a) => { if (!/\breturn\b/.test(a.source)) throw new ToolError('no_return', 'A ModuleScript must return one value', 'End it with "return ModuleName"'); return addScript(c, 'ModuleScript', a); }),
  define<{ target: string; source?: string; find?: string; replace?: string }>('edit_script', 'edit', 'Changes a script. Give find and replace for a small change (find must match exactly one place), or source to replace all of it.', O({ target: TARGET, find: S('Exact text to replace'), replace: S('New text'), source: S('The whole new source', { maxLength: 200000 }) }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target);
    if (!isScript(n.cls)) throw new ToolError('not_a_script', `${c.doc.path(n.id)} is a ${n.cls}`);
    const was = sourceOf(c.doc, n.id);
    let next = a.source;
    if (next === undefined) {
      if (!a.find) throw new ToolError('bad_arguments', 'Give find and replace, or source');
      const hits = was.split(a.find).length - 1;
      if (hits !== 1) throw new ToolError(hits ? 'ambiguous' : 'not_found', hits ? `That text is there ${hits} times` : 'That text is not in the script', hits ? 'Include more of the lines around it' : 'Use read_script and copy the text exactly');
      next = was.replace(a.find, () => a.replace ?? '');
    }
    c.doc.setProp(n.id, 'Source', source(next));
    return { ...brief(c, n), lines: next.split('\n').length, linesBefore: was.split('\n').length };
  }),
  define<{ target: string; from?: number; to?: number }>('read_script', 'read', 'Reads a script with line numbers.', O({ target: TARGET, from: { type: 'integer', description: 'First line' }, to: { type: 'integer', description: 'Last line' } }, ['target']), (c, a) => {
    const n = findNode(c.doc, a.target);
    if (!isScript(n.cls)) throw new ToolError('not_a_script', `${c.doc.path(n.id)} is a ${n.cls}`);
    const lines = sourceOf(c.doc, n.id).split('\n'), from = Math.max(1, a.from ?? 1), to = Math.min(lines.length, a.to ?? from + 399);
    return { ...brief(c, n), lines: lines.length, shown: `${from}-${to}`, source: lines.slice(from - 1, to).map((l, i) => `${from + i}\t${l}`).join('\n') };
  }),
  define<{ query: string; in?: string; limit?: number }>('search_project', 'read', 'Finds instances by name, class, tag or text inside scripts.', O({ query: S('Text to look for'), in: S('Where', { enum: ['names', 'scripts', 'classes', 'tags', 'all'] }), limit: { type: 'integer', description: 'At most this many', minimum: 1, maximum: 200 } }, ['query']), (c, a) => {
    const q = a.query.toLowerCase(), w = a.in ?? 'all', max = a.limit ?? 30, found: unknown[] = [];
    let total = 0;
    for (const n of c.doc.all()) {
      if (!n.parent) continue;
      if ((w === 'all' || w === 'names') && n.name.toLowerCase().includes(q) || (w === 'all' || w === 'classes') && n.cls.toLowerCase() === q || (w === 'all' || w === 'tags') && n.tags.some((t) => t.toLowerCase() === q)) { if (++total <= max) found.push(brief(c, n)); }
      else if ((w === 'all' || w === 'scripts') && isScript(n.cls)) { const hits = sourceOf(c.doc, n.id).split('\n').map((l, i) => [i + 1, l] as const).filter(([, l]) => l.toLowerCase().includes(q)); if (hits.length && ++total <= max) found.push({ ...brief(c, n), matches: hits.slice(0, 5).map(([i, l]) => `${i}: ${l.trim().slice(0, 140)}`) }); }
    }
    return { total, found };
  }),
  define<{ target?: string; depth?: number }>('inspect_hierarchy', 'read', 'Shows an object\'s properties and what is under it, or the whole game.', O({ target: S('Path or id. Leave out for the whole game'), depth: { type: 'integer', description: 'Levels to show', minimum: 0, maximum: 8 } }), (c, a) => {
    const root = a.target ? findNode(c.doc, a.target) : c.doc.root, max = a.depth ?? 2, lines: string[] = [];
    const go = (n: Node, d: number) => { if (lines.length > 240) return; const groups = new Map<string, Node[]>(); for (const k of c.doc.children(n.id)) { const key = `${k.cls}\0${k.name}`; (groups.get(key) ?? groups.set(key, []).get(key)!).push(k); } for (const list of groups.values()) { const k = list[0]!; lines.push(`${'  '.repeat(d)}${k.name} (${k.cls})${list.length > 1 ? ` x${list.length}` : ''}${k.children.length && d + 1 > max ? ` [${k.children.length} inside]` : ''}`); if (d < max) go(k, d + 1); } };
    go(root, 0);
    return { path: c.doc.path(root.id), class: root.cls, ...(a.target ? { properties: Object.fromEntries(Object.entries(root.props).slice(0, 40).map(([k, v]) => [k, toJson(c.doc, v, propInfo(root.cls, k))])), attributes: Object.fromEntries(Object.entries(root.attrs).map(([k, v]) => [k, v.v])), tags: root.tags } : {}), instances: [...c.doc.walk(root.id)].length - 1, tree: lines.join('\n') + (lines.length > 240 ? '\n… more not shown' : '') };
  }),
  define<{ class: string }>('describe_class', 'read', 'Lists a Roblox class\'s settable properties and their types, from Roblox\'s class database.', O({ class: S('Class name') }, ['class']), (_c, a) => { if (!classExists(a.class)) throw new ToolError('unknown_class', `Roblox has no class "${a.class}"`); return { class: a.class, creatable: isCreatable(a.class), properties: propsOf(a.class).filter((p) => p.scriptable && !p.readOnly).map((p) => `${p.name}: ${p.enumName ? `Enum.${p.enumName}` : p.type}`) }; }),
  define<{ query: string }>('lookup_api', 'read', 'Looks up a class, member, type or enum in Roblox\'s official reference, such as "TweenService" or "DataStore:UpdateAsync".', O({ query: S('Name') }, ['query']), async (c, a) => { if (!c.docs) throw new ToolError('unavailable', 'The API reference is not loaded'); const r = await c.docs(a.query); if (!r) throw new ToolError('not_found', `The reference has nothing called "${a.query}"`, 'Do not invent it. Try another name'); return r; }),
  define<{ name: string; base: string; color?: unknown; texture?: string; roughness?: string; normal?: string; metalness?: string; studsPerTile?: number }>('create_material', 'edit', 'Makes a MaterialVariant parts can use through MaterialVariant. Pictures are Roblox asset ids or pictures added to the project.', O({ name: S('Name'), base: S('Base material, such as Concrete'), texture: S('Colour picture id'), normal: S('Normal map id'), roughness: S('Roughness map id'), metalness: S('Metalness map id'), studsPerTile: N('Studs one tile covers', { minimum: 0.1, maximum: 1000 }), color: COLOR }, ['name', 'base']), (c, a) => {
    const ms = c.doc.service('MaterialService')?.id ?? c.doc.create('MaterialService', 'root'), id = c.doc.create('MaterialVariant', ms, { name: a.name, props: { BaseMaterial: pv('token', enumValue('Material', a.base)), StudsPerTile: pv('float', a.studsPerTile ?? 10) } });
    const put = (name: string, v?: string) => { if (!v) return; for (const k of [`${name}Content`, name]) { const i = propInfo('MaterialVariant', k); if (i) { c.doc.setProp(id, i.name, fromJson(c.doc, i, v)); return; } } };
    put('ColorMap', a.texture); put('NormalMap', a.normal); put('RoughnessMap', a.roughness); put('MetalnessMap', a.metalness);
    return add(c, id);
  }),
  define<{ parent: string; kind?: string; color?: unknown; brightness?: number; range?: number; angle?: number; face?: string }>('create_light', 'edit', 'Adds a light to a part.', O({ parent: S('The part that shines'), kind: S('Kind', { enum: ['PointLight', 'SpotLight', 'SurfaceLight'] }), color: COLOR, brightness: N('Brightness', { minimum: 0, maximum: 40 }), range: N('Range in studs', { minimum: 0, maximum: 60 }), angle: N('Beam angle for spot and surface lights', { minimum: 0, maximum: 180 }), face: S('Side it shines from') }, ['parent']), (c, a) => {
    const p = findNode(c.doc, a.parent), kind = a.kind ?? 'PointLight';
    if (!isA(p.cls, 'BasePart') && p.cls !== 'Attachment') throw new ToolError('wrong_place', `Lights shine only from a part or an attachment, and ${p.name} is a ${p.cls}`);
    const id = c.doc.create(kind, p.id);
    applyProps(c, id, { ...(a.color ? { Color: a.color } : {}), Brightness: a.brightness ?? 1.5, Range: a.range ?? 16, ...(kind !== 'PointLight' ? { Angle: a.angle ?? 90, ...(a.face ? { Face: a.face } : {}) } : {}) });
    return add(c, id);
  }),
  define<{ position: Vec3; name?: string; size?: Vec3; team_color?: string; parent?: string }>('create_spawn_location', 'edit', 'Adds a place where players appear.', O({ position: V3('Centre of the pad'), size: V3('Size of the pad'), name: S('Name'), team_color: S('Only for the team with this Roblox colour name'), parent: PARENT }, ['position']), (c, a) => {
    const id = c.doc.create('SpawnLocation', parentOf(c, a.parent, 'Workspace'), { name: a.name ?? 'SpawnLocation', props: { Size: pv('Vector3', a.size ? (numbers(a.size, 3, 'size') as Vec3) : [12, 1, 12]), CFrame: pv('CFrame', M.at(numbers(a.position, 3, 'position') as Vec3)), Anchored: pv('bool', true), Neutral: pv('bool', !a.team_color), TopSurface: pv('token', 0), BottomSurface: pv('token', 0) } });
    if (a.team_color) setChecked(c.doc, id, 'TeamColor', a.team_color);
    return add(c, id);
  }),
  define<{ root?: string; name: string; parent?: string; properties?: Record<string, unknown>; children: GuiSpec[] }>('create_gui', 'edit', 'Builds an interface as a tree. Each node is {class, name, properties, children}. Use Scale in UDim2 [xScale, xOffset, yScale, yOffset] so it fits every screen, and keep buttons at least 44 pixels tall.', O({ name: S('Name'), root: S('Kind of container', { enum: GUI_ROOTS }), parent: S('StarterGui for ScreenGui, a part for the others'), properties: { type: 'object', description: 'Properties of the container' }, children: { type: 'array', items: { type: 'object' }, description: 'The tree' } }, ['name', 'children']), (c, a) => {
    const kind = a.root ?? 'ScreenGui', parent = parentOf(c, a.parent, 'StarterGui');
    if (kind !== 'ScreenGui' && !isA(c.doc.need(parent).cls, 'BasePart')) throw new ToolError('wrong_place', `${kind} needs a part as its parent`);
    if (c.doc.childNamed(parent, a.name)) throw new ToolError('exists', `${c.doc.path(parent)}.${a.name} already exists`, 'Delete or edit it instead');
    const id = guiTree(c, parent, { class: kind, name: a.name, ...(a.properties ? { properties: a.properties } : {}), children: a.children }), n = [...c.doc.walk(id)], small = n.filter((x) => isA(x.cls, 'GuiButton')).filter((x) => { const s = x.props.Size?.v as number[] | undefined; return s && s[2] === 0 && s[3]! < 40; }).map((x) => x.name);
    return { ...add(c, id), elements: n.length, ...(small.length ? { warning: `Too small to tap: ${small.join(', ')}` } : {}) };
  }),
  define<{ kind: PropKind; position: Vec3; turn?: number; name?: string; parent?: string; text?: string; color?: unknown; seed?: number; tags?: string[] }>('place_prop', 'edit', `Places a ready-made object built from parts: ${PROP_KINDS.join(', ')}. The position is where it meets the ground.`, O({ kind: S('Which one', { enum: PROP_KINDS }), position: V3('Where it stands'), turn: N('Degrees around Y'), name: S('Name'), text: S('Words on a sign'), color: COLOR, seed: { type: 'integer', description: 'Different numbers look different' }, tags: { type: 'array', items: { type: 'string' } }, parent: PARENT }, ['kind', 'position']), (c, a) => add(c, PROPS[a.kind](c.doc, parentOf(c, a.parent, 'Workspace'), M.yaw(numbers(a.position, 3, 'position') as Vec3, ((a.turn ?? 0) * Math.PI) / 180), random(a.seed ?? c.doc.size), { ...(a.name ? { name: a.name } : {}), ...(a.text ? { text: a.text } : {}), ...(a.color ? { color: colour(a.color) } : {}), ...(a.tags ? { tags: a.tags } : {}) }))),
  define<{ name: string; size: Vec3; position: Vec3; floors?: number; color?: unknown; material?: string; roof?: string; turn?: number; parent?: string }>('create_building', 'edit', 'Builds a hollow building with a doorway, windows, floors, stairs and a roof.', O({ name: S('Name'), size: V3('[width, height of one floor, depth] in studs. Floors need 12 or more'), position: V3('Centre of the ground floor'), floors: { type: 'integer', description: 'How many floors', minimum: 1, maximum: 12 }, color: COLOR, material: S('Wall material'), roof: S('Roof', { enum: ['flat', 'gable'] }), turn: N('Degrees around Y'), parent: PARENT }, ['name', 'size', 'position']), (c, a) => add(c, building(c, a))),
  define<{ kind: string; size?: number; height?: number; seed?: number }>('make_landscape', 'destructive', 'Replaces the terrain with an island, hills, desert or snow.', O({ kind: S('Kind', { enum: ['island', 'hills', 'desert', 'snow'] }), size: N('Width in studs', { minimum: 96, maximum: 768 }), height: N('Height of hills', { minimum: 8, maximum: 160 }), seed: { type: 'integer', description: 'Different numbers give different land' } }, ['kind']), (c, a) => { const v = landscape(c.doc, { kind: a.kind as 'island', size: a.size ?? 320, height: a.height ?? 60, seed: a.seed ?? 7 }); return { cells: v.cells, hint: a.kind === 'island' ? 'Sea level is 0' : 'Ground is about 4 studs up and higher on hills' }; }),
  define<{ name: string; position: Vec3; mode?: string; lines?: string[]; speed?: number; range?: number; skin?: unknown; shirt?: unknown; legs?: unknown; parent?: string }>('create_npc', 'edit', 'Adds a character with a Humanoid that can stand, wander, patrol or follow, and talk.', O({ name: S('Name'), position: V3('Where the feet are'), mode: S('What it does', { enum: ['Stand', 'Wander', 'Patrol', 'Follow'] }), lines: { type: 'array', items: { type: 'string' }, description: 'What it says when talked to' }, speed: N('Studs per second', { minimum: 0, maximum: 60 }), range: N('How far it goes, in studs', { minimum: 0, maximum: 500 }), skin: COLOR, shirt: COLOR, legs: COLOR, parent: PARENT }, ['name', 'position']), (c, a) => add(c, npc(c, a))),
  define<{ system: SystemName }>('add_game_system', 'edit', `Adds a tested game system in Luau: ${SYSTEMS.join(', ')}. They share ReplicatedStorage.Config and start from ServerScriptService.Main.`, O({ system: S('Which one', { enum: SYSTEMS }) }, ['system']), (c, a) => {
    const sss = parentOf(c, 'ServerScriptService', 'ServerScriptService'), folder = c.doc.childNamed(sss, 'Services')?.id ?? c.doc.create('Folder', sss, { name: 'Services' });
    if (c.doc.childNamed(folder, a.system)) throw new ToolError('exists', `${a.system} is already in the project`);
    if (!c.doc.find('ReplicatedStorage.Config')) throw new ToolError('missing', 'These systems need ReplicatedStorage.Config and Remotes', 'Use generate_game first, or write your own script');
    return add(c, c.doc.create('ModuleScript', folder, { name: a.system, props: { Source: source(luau(a.system)) } }));
  }),
  define<{ description: string; design?: unknown }>('plan_game', 'read', 'Turns a description into a structured game plan (genre, world, resources, recipes, enemies, progression) and checks that it can be played.', O({ description: S('What the game is'), design: { type: 'object', description: 'Your own changes to the plan' } }, ['description']), (_c, a) => { const r = mergeDesign(designFromText(a.description), a.design ?? {}); return { plan: r.design satisfies GameDesign, notes: r.notes }; }),
  define<Record<string, never>>('run_luau_validation', 'read', 'Type-checks every script with Roblox\'s own Luau checker and returns each problem with its line.', O({}), async (c) => { const p = await c.validate(); return { scripts: scriptsOf(c.doc).length, errors: p.filter((x) => x.severity === 'error').length, warnings: p.filter((x) => x.severity === 'warning').length, problems: p.slice(0, 40) }; }),
  define<{ seconds?: number }>('run_playtest', 'read', 'Plays the game in StudioR\'s own preview for some seconds and returns errors and output. This is not the real Roblox engine.', O({ seconds: N('How long', { minimum: 1, maximum: 60 }) }), async (c, a) => { if (!c.playTest) throw new ToolError('unavailable', 'The preview is not available here'); return { ...(await c.playTest(a.seconds ?? 5)), engine: 'StudioR preview, not Roblox' }; }),
  define<Record<string, never>>('compatibility_report', 'read', 'Lists what will and will not carry over to Roblox, and broken references.', O({}), (c): CompatReport => compatibility(c.doc)),
  define<{ format?: 'rbxl' | 'rbxlx' }>('export_project', 'read', 'Prepares a Roblox place file and reports anything that could not be written.', O({ format: S('Format', { enum: ['rbxl', 'rbxlx'] }) }), (c, a) => { if (!c.exportPlace) throw new ToolError('unavailable', 'Exporting is not available here'); return c.exportPlace(a.format ?? 'rbxl'); }),
  define<{ note?: string }>('publish_project', 'publish', 'Publishes the place to the connected Roblox account. Always asks the person first.', O({ note: S('What changed') }), async (c, a) => { if (!c.publish) throw new ToolError('not_connected', 'No Roblox account is connected', 'The person can connect one in Publish'); return c.publish(a.note ?? ''); }),
];
const byName = new Map(TOOLS.map((t) => [t.name, t]));
export const toolNamed = (n: string) => byName.get(n);

export function building(c: ToolContext, a: { name: string; size: Vec3; position: Vec3; floors?: number; color?: unknown; material?: string; roof?: string; turn?: number; parent?: string }): string {
  const [w, h, d] = numbers(a.size, 3, 'size') as Vec3, n = a.floors ?? 1;
  if (w < 14 || d < 14 || h < 9 || w > 400 || d > 400 || h > 60) throw new ToolError('bad_value', 'A building needs a width and depth of 14 to 400 studs and floors 9 to 60 studs high');
  const at = M.yaw(numbers(a.position, 3, 'position') as Vec3, ((a.turn ?? 0) * Math.PI) / 180), color = a.color ? colour(a.color) : ([201, 190, 172] as Vec3), material = a.material ?? 'Concrete', t = 1, doc = c.doc;
  enumValue('Material', material);
  const id = doc.create('Model', parentOf(c, a.parent, 'Workspace'), { name: a.name });
  const put = (name: string, size: Vec3, p: Vec3, col: Vec3 = color, m = material, extra: Props = {}) => part(doc, id, name, { size, at: M.mul(at, M.at(p)), color: col, material: m, props: extra });
  const wall = (side: number, len: number, off: number, y: number, door: boolean) => {
    const along = (u: number, v: number, l: number, hh: number, name: string, col?: Vec3, m?: string, extra?: Props) => put(name, side < 2 ? [l, hh, t] : [t, hh, l], side < 2 ? [u, y + v, off] : [off, y + v, u], col, m, extra);
    if (door) { const dw = 7, dh = Math.min(9, h - 2), s = (len - dw) / 2; along(-(dw + s) / 2, h / 2, s, h, 'Wall'); along((dw + s) / 2, h / 2, s, h, 'Wall'); along(0, dh + (h - dh) / 2, dw, h - dh, 'Wall'); return; }
    const count = Math.max(1, Math.floor(len / 14)), ww = Math.min(6, len / count - 4), wh = h * 0.42, sill = h * 0.3, gap = len / count;
    along(0, sill / 2, len, sill, 'Wall'); along(0, (sill + wh + h) / 2, len, h - sill - wh, 'Wall');
    for (let i = 0; i <= count; i++) { const l = i === 0 ? -len / 2 : -len / 2 + (i - 0.5) * gap + ww / 2, r = i === count ? len / 2 : -len / 2 + (i + 0.5) * gap - ww / 2; if (r - l > 0.05) along((l + r) / 2, sill + wh / 2, r - l, wh, 'Wall'); if (i < count) along(-len / 2 + (i + 0.5) * gap, sill + wh / 2, ww, wh, 'Window', [170, 214, 230], 'Glass', { Transparency: pv('float', 0.55) }); }
  };
  const floor = put('Floor', [w, t, d], [0, -t / 2 + 0.05, 0], [150, 128, 104], 'WoodPlanks'); doc.setProp(id, 'PrimaryPart', pv('Ref', floor));
  for (let f = 0; f < n; f++) {
    const y = f * h;
    if (f) { const hole = 8, run = Math.min(d - 4, 16); put('Floor', [w - hole - t, t, d - t * 2], [-(hole - t) / 2 - 0.0, y - t / 2, 0], [150, 128, 104], 'WoodPlanks'); put('Floor', [hole, t, d - run - t * 2], [(w - hole - t * 2) / 2, y - t / 2, run / 2], [150, 128, 104], 'WoodPlanks'); const steps = Math.ceil(h / 1.3); for (let s = 0; s < steps; s++) put('Stair', [6, h / steps, run / steps + 0.2], [(w - hole - t * 2) / 2, y - h + (s + 0.5) * (h / steps), run / 2 - d / 2 + t - run / 2 + (run / steps) * (s + 0.5)], [130, 108, 86], 'WoodPlanks'); }
    wall(0, w, -(d - t) / 2, y, f === 0); wall(1, w, (d - t) / 2, y, false); wall(2, d - t * 2, -(w - t) / 2, y, false); wall(3, d - t * 2, (w - t) / 2, y, false);
  }
  const top = n * h;
  if (a.roof === 'gable') { const rise = d * 0.32, l = Math.hypot(d / 2 + 1.5, rise); for (const s of [1, -1]) part(doc, id, 'Roof', { size: [w + 3, 1, l], at: M.mul(at, M.withPos(M.axisAngle([1, 0, 0], s * Math.atan2(rise, d / 2 + 1.5)), [0, top + rise / 2, (s * (d / 2 + 1.5)) / 2])), color: [128, 72, 58], material: 'RoofShingles' }); for (const s of [1, -1]) for (const q of [1, -1]) part(doc, id, 'Gable', { shape: 'Wedge', size: [t, rise - 0.6, d / 2], at: M.mul(at, M.mul(M.at([(s * (w - t)) / 2, top + (rise - 0.6) / 2, (q * d) / 4]), M.yaw([0, 0, 0], q > 0 ? Math.PI : 0))), color, material }); }
  else { put('Roof', [w, t, d], [0, top + t / 2, 0], [92, 94, 98], 'Concrete'); for (const s of [1, -1]) { put('Parapet', [w, 2, t], [0, top + t + 1, (s * (d - t)) / 2]); put('Parapet', [t, 2, d - t * 2], [(s * (w - t)) / 2, top + t + 1, 0]); } }
  return id;
}
export function npc(c: ToolContext, a: { name: string; position: Vec3; mode?: string; lines?: string[]; speed?: number; range?: number; skin?: unknown; shirt?: unknown; legs?: unknown; parent?: string }): string {
  const p = numbers(a.position, 3, 'position') as Vec3;
  const id = humanoid(c.doc, parentOf(c, a.parent, 'Workspace'), a.name, M.at([p[0], p[1] + 3, p[2]]), { skin: a.skin ? colour(a.skin) : [234, 192, 134], shirt: a.shirt ? colour(a.shirt) : [70, 130, 180], legs: a.legs ? colour(a.legs) : [60, 66, 82] }, { attrs: { Mode: pv('string', a.mode ?? 'Stand'), Speed: pv('double', a.speed ?? 10), Range: pv('double', a.range ?? 24), Lines: pv('string', (a.lines ?? []).join('\n')) } });
  c.doc.create('Script', id, { name: 'Npc', props: { Source: source(luau('Npc')) } });
  const sp = c.doc.service('StarterPlayer')?.id ?? c.doc.create('StarterPlayer', 'root'), sps = c.doc.children(sp).find((n) => n.cls === 'StarterPlayerScripts')?.id ?? c.doc.create('StarterPlayerScripts', sp);
  if (!c.doc.childNamed(sps, 'NpcMotion')) c.doc.create('LocalScript', sps, { name: 'NpcMotion', props: { Source: source(luau('NpcMotion')) } });
  return id;
}

/** What a call would do, in words, and whether it needs the person's yes first. */
function needsYes(t: Tool, c: ToolContext, a: Record<string, unknown>): { title: string; detail: string } | null {
  if (t.risk === 'publish') return { title: 'Publish to Roblox', detail: 'Players will get this version of the game.' };
  if (t.name === 'make_landscape') { const ws = c.doc.service('Workspace'), ter = ws && c.doc.children(ws.id).find((n) => n.cls === 'Terrain'); return ter && (ter.props.StudioRVoxels || ter.props.SmoothGrid) && !c.made.has('terrain') ? { title: 'Replace the terrain', detail: 'The land that is there now goes away. Undo brings it back.' } : null; }
  if (t.name === 'delete_object') { const n = findNode(c.doc, a.target); if ([...c.doc.walk(n.id)].every((x) => c.made.has(x.id))) return null; return { title: `Delete ${n.name}`, detail: `${c.doc.path(n.id)} and ${[...c.doc.walk(n.id)].length - 1} things inside it. Undo brings it back.` }; }
  if (t.name === 'edit_script' && a.source !== undefined) { const n = findNode(c.doc, a.target); return c.made.has(n.id) || !sourceOf(c.doc, n.id).trim() ? null : { title: `Rewrite ${n.name}`, detail: `All ${sourceOf(c.doc, n.id).split('\n').length} lines of ${c.doc.path(n.id)} are replaced. Undo brings them back.` }; }
  return null;
}

/** Runs one tool. It never throws: every outcome is a structured result, and every call lands in the log. */
export async function callTool(c: ToolContext, name: string, args: unknown, log?: (e: LogEntry) => void): Promise<ToolResult> {
  const start = performance.now(), t = byName.get(name);
  const done = (result: ToolResult): ToolResult => { log?.({ at: Date.now(), by: c.source, tool: name, args, result, ms: Math.round(performance.now() - start) }); return result; };
  const fail = (code: string, message: string, hint?: string) => done({ ok: false, error: { code, message, ...(hint ? { hint } : {}) } });
  if (!t) return fail('unknown_tool', `There is no tool called "${name}"`, `Tools: ${TOOLS.map((x) => x.name).join(', ')}`);
  const a = (args ?? {}) as Record<string, unknown>, wrong = checkArgs(t.params, a);
  if (wrong.length) return fail('bad_arguments', wrong.join('; '));
  try {
    const ask = needsYes(t, c, a);
    if (ask && !(await c.approve({ tool: name, ...ask }))) return fail('not_allowed', 'The person said no to this step', 'Do not try it another way. Carry on without it, or ask what they want');
    if (t.risk === 'publish') await c.checkpoint?.('Before publishing');
    const data = t.risk === 'read' || t.risk === 'publish' ? await t.run(c, a as never) : c.doc.transact(name.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()), () => t.run(c, a as never), c.source);
    if (t.name === 'make_landscape') c.made.add('terrain');
    return done({ ok: true, data });
  } catch (e) {
    if (e instanceof ToolError) return fail(e.code, e.message, e.hint);
    return fail('failed', e instanceof Error ? e.message : String(e));
  }
}
export const toolSchemas = (names: readonly string[]) => TOOLS.filter((t) => names.includes(t.name)).map((t) => ({ type: 'function' as const, function: { name: t.name, description: t.description, parameters: jsonSchema(t.params) } }));
/** Standard JSON Schema, for providers. "any" becomes a schema without a type. */
export function jsonSchema(s: Schema): Record<string, unknown> {
  const { type, items, properties, ...rest } = s;
  return { ...(type === 'any' ? {} : { type }), ...rest, ...(items ? { items: jsonSchema(items) } : {}), ...(properties ? { properties: Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, jsonSchema(v)])) } : {}) };
}
export { SCRIPT_CLASSES };
