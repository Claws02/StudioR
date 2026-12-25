import { type Landscape, groundHeight, makeLandscape } from '@/scene/terrain/landscape';
import { VOXEL_PROP, Voxels } from '@/scene/terrain/voxels';
import type { SceneDoc } from '@/scene/doc';
import { type CFrameArray, type Props, pv, type Vec3 } from '@/scene/values/types';
import { enumItems } from '@/scene/reflection';
import * as M from '@/shared/cframe';

/** Small helpers the ready-made pieces are built with. Everything goes through SceneDoc, so it can be undone. */
export const mat = (name: string) => pv('token', enumItems('Material')[name] ?? 256);
export const rgb = (c: Vec3) => pv('Color3uint8', c);
export const col = (c: Vec3) => pv('Color3', [c[0] / 255, c[1] / 255, c[2] / 255]);
export const udim2 = (xs: number, xo: number, ys: number, yo: number) => pv('UDim2', [xs, xo, ys, yo]);
export const source = (s: string) => pv('ProtectedString', s);
export const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export interface PartInit { shape?: 'Block' | 'Ball' | 'Cylinder' | 'Wedge'; size: Vec3; at: CFrameArray | Vec3; color: Vec3; material?: string; solid?: boolean; loose?: boolean; props?: Props; attrs?: Props; tags?: string[] }
export function part(doc: SceneDoc, parent: string, name: string, p: PartInit): string {
  const cf = p.at.length === 3 ? M.at(p.at as Vec3) : (p.at as CFrameArray);
  return doc.create(p.shape === 'Wedge' ? 'WedgePart' : 'Part', parent, {
    name, tags: p.tags ?? [], attrs: p.attrs ?? {},
    props: { ...(p.shape === 'Ball' || p.shape === 'Cylinder' ? { Shape: pv('token', p.shape === 'Ball' ? 0 : 2) } : {}), Size: pv('Vector3', p.size), CFrame: pv('CFrame', M.roundCF(cf)), Anchored: pv('bool', !p.loose), CanCollide: pv('bool', p.solid ?? true), Color: rgb(p.color), Material: mat(p.material ?? 'SmoothPlastic'), TopSurface: pv('token', 0), BottomSurface: pv('token', 0), ...p.props },
  });
}
/** A model at a place: `fn` gets a function that adds parts in the model's own space. */
export function model(doc: SceneDoc, parent: string, name: string, at: CFrameArray, fn: (add: (name: string, p: PartInit) => string, id: string) => string, init: { attrs?: Props; tags?: string[] } = {}): string {
  const id = doc.create('Model', parent, { name, attrs: init.attrs ?? {}, tags: init.tags ?? [] });
  const main = fn((n, p) => part(doc, id, n, { ...p, at: M.mul(at, p.at.length === 3 ? M.at(p.at as Vec3) : (p.at as CFrameArray)) }), id);
  doc.setProp(id, 'PrimaryPart', pv('Ref', main));
  return id;
}
const tilt = (p: Vec3, axis: Vec3, a: number) => M.withPos(M.axisAngle(axis, a), p);
const UP = Math.PI / 2;
/** A cylinder that stands up. Roblox cylinders lie along X. */
const upright = (p: Vec3): CFrameArray => tilt(p, [0, 0, 1], UP);

export type PropKind = 'palm' | 'tree' | 'pine' | 'cactus' | 'rock' | 'bush' | 'crystal' | 'campfire' | 'chest' | 'hut' | 'ruin' | 'tower' | 'dock' | 'boat' | 'coin' | 'lamp' | 'fence' | 'sign';
type Maker = (doc: SceneDoc, parent: string, at: CFrameArray, r: () => number, opts: { name?: string; attrs?: Props; tags?: string[]; text?: string; color?: Vec3 }) => string;
const WOOD: Vec3 = [105, 74, 48], PLANK: Vec3 = [150, 110, 72], STONE: Vec3 = [128, 130, 133];

export const PROPS: Record<PropKind, Maker> = {
  palm: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Palm', at, (add) => {
    const lean = 0.08 + r() * 0.14, h = 3.6 + r() * 0.9;
    let p: CFrameArray = M.identity(), first = '';
    for (let i = 0; i < 5; i++) { p = M.mul(p, tilt([0, h / 2, 0], [0, 0, 1], -lean * (i ? 0.55 : 1))); const id = add(i ? `Trunk${i + 1}` : 'Trunk', { shape: 'Cylinder', size: [h + 0.4, 1.7 - i * 0.18, 1.7 - i * 0.18], at: M.mul(p, tilt([0, 0, 0], [0, 0, 1], UP)), color: [134 - i * 4, 104 - i * 3, 72], material: 'Wood', solid: i < 3 }); first ||= id; p = M.mul(p, M.at([0, h / 2, 0])); }
    const n = 7;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + r() * 0.3, base = M.mul(p, M.yaw([0, 0, 0], a)); add('Leaf', { shape: 'Wedge', size: [1.9, 0.5, 5.2], at: M.mul(base, tilt([0, 0.35, -2.5], [1, 0, 0], 0.16)), color: [62 + r() * 24, 142 + r() * 22, 60], material: 'Grass', solid: false }); add('Leaf', { shape: 'Wedge', size: [1.5, 0.4, 4.6], at: M.mul(base, tilt([0, -0.8, -6.6], [1, 0, 0], -0.62)), color: [58, 130 + r() * 18, 56], material: 'Grass', solid: false }); }
    for (let i = 0; i < 3; i++) add('Coconut', { shape: 'Ball', size: [1, 1, 1], at: M.mul(p, M.at([Math.cos(i * 2.1) * 0.8, -0.5, Math.sin(i * 2.1) * 0.8])), color: [92, 62, 38], solid: false });
    return first;
  }, o),
  tree: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Tree', at, (add) => {
    const h = 9 + r() * 4, first = add('Trunk', { shape: 'Cylinder', size: [h, 2, 2], at: upright([0, h / 2 - 0.5, 0]), color: WOOD, material: 'Wood' });
    const g: Vec3 = o.color ?? [74 + r() * 25, 128 + r() * 25, 58];
    for (const [x, y, z, s] of [[0, 2, 0, 9], [2.8, 0, 1, 6.5], [-2.6, 0.4, -1.4, 6.8], [0.4, 0.2, -3, 6]] as const) add('Leaves', { shape: 'Ball', size: [s, s, s], at: [x, h + y, z], color: [g[0] + r() * 10, g[1] + r() * 10, g[2]], material: 'LeafyGrass', solid: false });
    return first;
  }, o),
  pine: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Pine', at, (add) => {
    const k = 0.85 + r() * 0.4, first = add('Trunk', { shape: 'Cylinder', size: [6 * k, 1.6, 1.6], at: upright([0, 3 * k - 0.4, 0]), color: WOOD, material: 'Wood' });
    for (let i = 0; i < 5; i++) { const w = (9 - i * 1.65) * k; for (const a of [0, Math.PI / 4]) add('Branches', { size: [w, 1.7 * k, w], at: M.yaw([0, (5 + i * 2.1) * k, 0], a + i * 0.3), color: [40 + i * 5, 92 + i * 7, 62], material: 'LeafyGrass', solid: false }); add('Snow', { size: [w * 0.8, 0.35, w * 0.8], at: M.yaw([0, (5 + i * 2.1 + 0.95) * k, 0], i * 0.3), color: [238, 244, 250], material: 'Snow', solid: false }); }
    return first;
  }, o),
  cactus: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Cactus', at, (add) => {
    const h = 7 + r() * 4, g: Vec3 = [78, 128, 70], first = add('Stem', { shape: 'Cylinder', size: [h, 1.9, 1.9], at: upright([0, h / 2 - 0.4, 0]), color: g, material: 'Fabric' });
    add('Tip', { shape: 'Ball', size: [1.9, 1.9, 1.9], at: [0, h - 0.4, 0], color: g, material: 'Fabric', solid: false });
    for (const s of [1, -1]) { const y = h * (0.42 + r() * 0.2); add('Arm', { shape: 'Cylinder', size: [2, 1.2, 1.2], at: [s * 1.6, y, 0], color: g, material: 'Fabric', solid: false }); add('Arm', { shape: 'Cylinder', size: [2.6, 1.2, 1.2], at: upright([s * 2.4, y + 1.1, 0]), color: g, material: 'Fabric', solid: false }); }
    return first;
  }, o),
  rock: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Rock', at, (add) => {
    let first = '';
    for (let i = 0; i < 4; i++) { const s = 4.6 - i * 0.8 + r(); const id = add('Stone', { size: [s, s * (0.75 + r() * 0.3), s * (0.8 + r() * 0.3)], at: M.withPos(M.mul(M.yaw([0, 0, 0], r() * 6), M.axisAngle([r(), r(), r()], 0.5 + r())), i ? [Math.cos(i * 2.2) * 2.1, 0.9 + r() * 0.5, Math.sin(i * 2.2) * 2.1] : [0, 1.4, 0]), color: [STONE[0] + r() * 16 - 8, STONE[1] + r() * 16 - 8, STONE[2] + r() * 16 - 8], material: 'Slate' }); first ||= id; }
    return first;
  }, o),
  bush: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Berry bush', at, (add) => {
    let first = '';
    for (const [x, y, z, s] of [[0, 1.2, 0, 3.6], [1.4, 0.9, 0.6, 2.6], [-1.3, 1, -0.5, 2.8], [0.1, 1, 1.5, 2.5]] as const) { const id = add('Leaves', { shape: 'Ball', size: [s, s, s], at: [x, y, z], color: [64 + r() * 16, 118 + r() * 16, 56], material: 'LeafyGrass', solid: false }); first ||= id; }
    for (let i = 0; i < 9; i++) { const a = i * 2.4, y = 1 + (i % 3) * 0.75, k = Math.sqrt(Math.max(0.2, 1 - ((y - 1.2) / 1.9) ** 2)) * 1.95; add('Berry', { shape: 'Ball', size: [0.6, 0.6, 0.6], at: [Math.cos(a) * k, y, Math.sin(a) * k], color: o.color ?? [206, 44, 62], solid: false }); }
    return first;
  }, o),
  crystal: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Crystal', at, (add) => {
    let first = ''; const c = o.color ?? [90, 190, 255];
    for (let i = 0; i < 5; i++) { const h = i ? 2.4 + r() * 2 : 5.6; const id = add('Shard', { size: [1.1, h, 1.1], at: M.mul(M.yaw([i ? Math.cos(i * 1.6) * 1.3 : 0, h / 2 - 0.4, i ? Math.sin(i * 1.6) * 1.3 : 0], r() * 3), M.axisAngle([1, 0, 0.4], i ? 0.35 + r() * 0.3 : 0.08)), color: c, material: 'Neon' }); first ||= id; }
    return first;
  }, o),
  campfire: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Campfire', at, (add) => {
    const base = add('Embers', { shape: 'Cylinder', size: [0.5, 3.4, 3.4], at: upright([0, 0.25, 0]), color: [58, 48, 44], material: 'Basalt' });
    for (let i = 0; i < 8; i++) add('Stone', { size: [1.1, 0.9, 0.9], at: M.yaw([Math.cos((i / 8) * 6.283) * 2.1, 0.35, Math.sin((i / 8) * 6.283) * 2.1], -(i / 8) * 6.283), color: STONE, material: 'Slate' });
    for (let i = 0; i < 3; i++) add('Log', { shape: 'Cylinder', size: [3, 0.6, 0.6], at: M.mul(M.yaw([0, 0.75, 0], i * 1.05), M.axisAngle([0, 0, 1], 0.25)), color: WOOD, material: 'Wood', solid: false });
    doc.create('Fire', base, { props: { Size: pv('float', 6), Heat: pv('float', 9) } });
    doc.create('PointLight', base, { props: { Color: col([255, 170, 90]), Range: pv('float', 28), Brightness: pv('float', 2) } });
    return base;
  }, { ...o, tags: ['Campfire', ...(o.tags ?? [])] }),
  chest: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Chest', at, (add) => {
    const base = add('Box', { size: [4, 1.9, 2.6], at: [0, 0.95, 0], color: [128, 84, 46], material: 'WoodPlanks' });
    add('Lid', { shape: 'Cylinder', size: [4, 2.6, 2.6], at: [0, 1.95, 0], color: [142, 94, 52], material: 'WoodPlanks' });
    for (const x of [-1.5, 1.5]) add('Band', { shape: 'Cylinder', size: [0.4, 2.8, 2.8], at: [x, 1.95, 0], color: [224, 178, 70], material: 'Metal' });
    add('Lock', { size: [0.7, 0.9, 0.3], at: [0, 1.75, -1.4], color: [240, 196, 84], material: 'Metal' });
    return base;
  }, { ...o, tags: ['Chest', ...(o.tags ?? [])] }),
  hut: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Hut', at, (add) => {
    const floor = add('Floor', { size: [16, 1, 14], at: [0, 1.5, 0], color: PLANK, material: 'WoodPlanks' });
    for (const x of [-7.4, 7.4]) for (const z of [-6.4, 6.4]) add('Post', { size: [1.1, 14, 1.1], at: [x, 5, z], color: WOOD, material: 'Wood' });
    add('Wall', { size: [14, 8, 0.6], at: [0, 6, 6.4], color: [168, 128, 84], material: 'WoodPlanks' });
    for (const x of [-7.4, 7.4]) { add('Wall', { size: [0.6, 8, 5], at: [x, 6, 3.4], color: [168, 128, 84], material: 'WoodPlanks' }); add('Rail', { size: [0.5, 2.6, 7], at: [x, 3.3, -2.6], color: [150, 112, 70], material: 'WoodPlanks' }); }
    for (const s of [1, -1]) add('Roof', { size: [19, 0.9, 11], at: M.withPos(M.axisAngle([1, 0, 0], s * 0.62), [0, 14.4, s * 4.2]), color: [178 + r() * 10, 148, 88], material: 'Fabric' });
    add('Step', { size: [5, 0.8, 2], at: [0, 0.8, -8], color: PLANK, material: 'WoodPlanks' });
    const lamp = add('Lantern', { size: [0.9, 1.2, 0.9], at: [0, 9, 0], color: [255, 214, 130], material: 'Neon', solid: false });
    doc.create('PointLight', lamp, { props: { Color: col([255, 205, 130]), Range: pv('float', 22) } });
    return floor;
  }, o),
  ruin: (doc, parent, at, r, o) => model(doc, parent, o.name ?? 'Ruins', at, (add) => {
    const c: Vec3 = [156, 150, 136], base = add('Base', { shape: 'Cylinder', size: [1.6, 34, 34], at: upright([0, 0.4, 0]), color: c, material: 'Cobblestone' });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283, h = i % 3 === 1 ? 4 + r() * 3 : 11 + r() * 2; const x = Math.cos(a) * 13.4, z = Math.sin(a) * 13.4; add('Column', { shape: 'Cylinder', size: [h, 2.6, 2.6], at: upright([x, 1.2 + h / 2, z]), color: c, material: 'Limestone' }); add('Foot', { size: [3.6, 1, 3.6], at: M.yaw([x, 1.6, z], -a), color: c, material: 'Limestone' }); if (h > 10) add('Cap', { size: [3.6, 1, 3.6], at: M.yaw([x, 1.2 + h, z], -a), color: c, material: 'Limestone' }); }
    add('Altar', { size: [7, 3, 4], at: [0, 2.6, 4], color: [140, 136, 126], material: 'Limestone' });
    for (let i = 0; i < 4; i++) add('Rubble', { size: [2 + r() * 2, 1.6, 2], at: M.mul(M.yaw([r() * 18 - 9, 1.7, -r() * 9], r() * 6), M.axisAngle([1, 0, 1], r())), color: c, material: 'Limestone' });
    return base;
  }, o),
  tower: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Lookout', at, (add) => {
    let first = '';
    for (const x of [-4, 4]) for (const z of [-4, 4]) { const id = add('Leg', { size: [1.1, 26, 1.1], at: [x, 11, z], color: WOOD, material: 'Wood' }); first ||= id; }
    add('Deck', { size: [12, 1, 12], at: [0, 22, 0], color: PLANK, material: 'WoodPlanks' });
    for (const s of [-1, 1]) { add('Rail', { size: [12, 2.4, 0.5], at: [0, 23.8, s * 5.8], color: [150, 112, 70], material: 'WoodPlanks' }); if (s < 0) add('Rail', { size: [0.5, 2.4, 12], at: [s * 5.8, 23.8, 0], color: [150, 112, 70], material: 'WoodPlanks' }); }
    const ladder = add('Ladder', { size: [2, 24, 2], at: [7, 11.4, 0], color: [120, 84, 52], material: 'Wood' });
    doc.setProp(ladder, 'Transparency', pv('float', 0));
    for (let i = 0; i < 12; i++) add('Rung', { size: [0.4, 0.4, 2.6], at: [8.1, 1 + i * 2, 0], color: PLANK, material: 'Wood', solid: false });
    return first;
  }, o),
  dock: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Dock', at, (add) => {
    let first = '';
    for (let i = 0; i < 9; i++) { const id = add('Plank', { size: [8, 0.7, 3.8], at: [0, 2.2, -i * 4], color: [PLANK[0] - (i % 3) * 8, PLANK[1] - (i % 3) * 7, PLANK[2]], material: 'WoodPlanks' }); first ||= id; if (i % 2 === 0) for (const x of [-3.8, 3.8]) add('Pile', { shape: 'Cylinder', size: [14, 1.1, 1.1], at: upright([x, -2.6, -i * 4]), color: WOOD, material: 'Wood' }); }
    return first;
  }, o),
  boat: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Boat', at, (add) => {
    const hull = add('Hull', { size: [5, 1, 12], at: [0, 0.4, 0], color: [120, 78, 48], material: 'WoodPlanks' });
    for (const s of [-1, 1]) add('Side', { size: [0.5, 2.2, 12], at: tilt([s * 2.6, 1.4, 0], [0, 0, 1], -s * 0.2), color: [150, 60, 50], material: 'WoodPlanks' });
    add('Back', { size: [5, 2.2, 0.5], at: [0, 1.4, 6], color: [150, 60, 50], material: 'WoodPlanks' });
    add('Bench', { size: [4.6, 0.4, 1.4], at: [0, 1.6, 1.5], color: PLANK, material: 'WoodPlanks' });
    return hull;
  }, o),
  coin: (doc, parent, at, _r, o) => part(doc, parent, o.name ?? 'Coin', { shape: 'Cylinder', size: [0.5, 2.8, 2.8], at: M.mul(at, M.at([0, 2.6, 0])), color: o.color ?? [255, 205, 60], material: 'Metal', solid: false, attrs: o.attrs ?? {}, tags: ['Coin', ...(o.tags ?? [])] }),
  lamp: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Lamp', at, (add) => {
    const post = add('Post', { shape: 'Cylinder', size: [11, 0.8, 0.8], at: upright([0, 5.5, 0]), color: [60, 64, 70], material: 'Metal' });
    const g = add('Glass', { size: [1.6, 1.9, 1.6], at: [0, 11.6, 0], color: [255, 226, 160], material: 'Neon' });
    add('Cap', { size: [2.2, 0.4, 2.2], at: [0, 12.8, 0], color: [60, 64, 70], material: 'Metal' });
    doc.create('PointLight', g, { props: { Color: col([255, 220, 160]), Range: pv('float', 30), Brightness: pv('float', 1.6) } });
    return post;
  }, o),
  fence: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Fence', at, (add) => {
    let first = '';
    for (let i = 0; i < 4; i++) { const id = add('Post', { size: [0.8, 4, 0.8], at: [i * 4 - 6, 1.6, 0], color: WOOD, material: 'Wood' }); first ||= id; }
    for (const y of [1.4, 2.8]) add('Rail', { size: [12.8, 0.6, 0.4], at: [0, y, 0], color: PLANK, material: 'Wood' });
    return first;
  }, o),
  sign: (doc, parent, at, _r, o) => model(doc, parent, o.name ?? 'Sign', at, (add) => {
    const board = add('Board', { size: [8, 3.6, 0.5], at: [0, 5.4, 0], color: PLANK, material: 'WoodPlanks' });
    for (const x of [-3, 3]) add('Post', { size: [0.7, 7, 0.7], at: [x, 2.6, 0.4], color: WOOD, material: 'Wood' });
    const g = doc.create('SurfaceGui', board, { props: { Face: pv('token', 5), CanvasSize: pv('Vector2', [640, 288]) } });
    doc.create('TextLabel', g, { props: { Size: udim2(1, 0, 1, 0), BackgroundTransparency: pv('float', 1), Text: pv('string', o.text ?? 'Welcome'), TextScaled: pv('bool', true), TextColor3: col([52, 34, 20]) } });
    return board;
  }, o),
};
export const PROP_KINDS = Object.keys(PROPS) as PropKind[];

/** A six-limb humanoid with hinged joints, in the shape Roblox calls R6. */
export function humanoid(doc: SceneDoc, parent: string, name: string, at: CFrameArray, look: { skin: Vec3; shirt: Vec3; legs: Vec3; eyes?: Vec3; scale?: number }, init: { attrs?: Props; tags?: string[] } = {}): string {
  const k = look.scale ?? 1, id = doc.create('Model', parent, { name, attrs: init.attrs ?? {}, tags: ['Walker', ...(init.tags ?? [])] });
  const v = (x: number, y: number, z: number): Vec3 => [x * k, y * k, z * k], ids: Record<string, string> = {};
  const add = (n: string, size: Vec3, p: Vec3, color: Vec3, extra: Partial<PartInit> = {}) => { ids[n] = part(doc, id, n, { size, at: M.mul(at, M.at(p)), color, loose: true, solid: n === 'Torso' || n === 'Head', material: 'SmoothPlastic', ...extra }); };
  add('HumanoidRootPart', v(2, 2, 1), [0, 0, 0], look.shirt, { props: { Transparency: pv('float', 1) } });
  add('Torso', v(2, 2, 1), [0, 0, 0], look.shirt);
  add('Head', v(1.2, 1.2, 1.2), v(0, 1.6, 0), look.skin);
  for (const [n, x, y, c] of [['Left Arm', -1.5, 0, look.skin], ['Right Arm', 1.5, 0, look.skin], ['Left Leg', -0.5, -2, look.legs], ['Right Leg', 0.5, -2, look.legs]] as const) add(n, v(1, 2, 1), v(x, y, 0), c);
  for (const s of [-1, 1]) { const e = part(doc, id, 'Eye', { size: v(0.22, 0.3, 0.1), at: M.mul(at, M.at(v(s * 0.28, 1.72, -0.61))), color: look.eyes ?? [25, 25, 30], loose: true, solid: false, material: look.eyes ? 'Neon' : 'SmoothPlastic' }); doc.create('WeldConstraint', e, { props: { Part0: pv('Ref', ids.Head!), Part1: pv('Ref', e) } }); }
  const joint = (n: string, a: string, b: string, c0: Vec3, c1: Vec3) => doc.create('Motor6D', ids[a]!, { name: n, props: { Part0: pv('Ref', ids[a]!), Part1: pv('Ref', ids[b]!), C0: pv('CFrame', M.at(c0)), C1: pv('CFrame', M.at(c1)) } });
  joint('RootJoint', 'HumanoidRootPart', 'Torso', [0, 0, 0], [0, 0, 0]);
  joint('Neck', 'Torso', 'Head', v(0, 1, 0), v(0, -0.6, 0));
  joint('Left Shoulder', 'Torso', 'Left Arm', v(-1.5, 0.5, 0), v(0, 0.5, 0)); joint('Right Shoulder', 'Torso', 'Right Arm', v(1.5, 0.5, 0), v(0, 0.5, 0));
  joint('Left Hip', 'Torso', 'Left Leg', v(-0.5, -1, 0), v(0, 1, 0)); joint('Right Hip', 'Torso', 'Right Leg', v(0.5, -1, 0), v(0, 1, 0));
  doc.create('Humanoid', id, { props: { RigType: pv('token', 0), HipHeight: pv('float', (k - 1) * 3 > 0 ? 0 : 0) } });
  doc.setProp(id, 'PrimaryPart', pv('Ref', ids.HumanoidRootPart!));
  return id;
}

/** The fifteen-part body Roblox gives players, plain and blocky. Animations made on it fit every R15 avatar, because the part names match. */
export function humanoid15(doc: SceneDoc, parent: string, name: string, at: CFrameArray, look: { skin: Vec3; shirt: Vec3; legs: Vec3 }): string {
  const id = doc.create('Model', parent, { name }), ids: Record<string, string> = {}, spot: Record<string, Vec3> = {};
  const add = (n: string, size: Vec3, p: Vec3, color: Vec3, see = true) => { spot[n] = p; ids[n] = part(doc, id, n, { size, at: M.mul(at, M.at(p)), color, loose: true, solid: n.includes('Torso') || n === 'Head', material: 'SmoothPlastic', ...(see ? {} : { props: { Transparency: pv('float', 1) } }) }); };
  const joint = (n: string, a: string, b: string, p: Vec3) => doc.create('Motor6D', ids[b]!, { name: n, props: { Part0: pv('Ref', ids[a]!), Part1: pv('Ref', ids[b]!), C0: pv('CFrame', M.at(M.sub(p, spot[a]!))), C1: pv('CFrame', M.at(M.sub(p, spot[b]!))) } });
  add('HumanoidRootPart', [2, 2, 1], [0, 0, 0], look.shirt, false); add('LowerTorso', [2, 0.4, 1], [0, -0.8, 0], look.legs); add('UpperTorso', [2, 1.6, 1], [0, 0.2, 0], look.shirt); add('Head', [1.2, 1.2, 1.2], [0, 1.6, 0], look.skin);
  joint('Root', 'HumanoidRootPart', 'LowerTorso', [0, -1, 0]); joint('Waist', 'LowerTorso', 'UpperTorso', [0, -0.6, 0]); joint('Neck', 'UpperTorso', 'Head', [0, 1, 0]);
  for (const [s, x] of [['Left', -1], ['Right', 1]] as const) {
    add(`${s}UpperArm`, [1, 1, 1], [1.5 * x, 0.5, 0], look.shirt); add(`${s}LowerArm`, [1, 0.8, 1], [1.5 * x, -0.4, 0], look.skin); add(`${s}Hand`, [1, 0.2, 1], [1.5 * x, -0.9, 0], look.skin);
    add(`${s}UpperLeg`, [1, 1, 1], [0.5 * x, -1.5, 0], look.legs); add(`${s}LowerLeg`, [1, 0.8, 1], [0.5 * x, -2.4, 0], look.legs); add(`${s}Foot`, [1, 0.2, 1], [0.5 * x, -2.9, 0], look.legs);
    joint(`${s}Shoulder`, 'UpperTorso', `${s}UpperArm`, [1.5 * x, 0.6, 0]); joint(`${s}Elbow`, `${s}UpperArm`, `${s}LowerArm`, [1.5 * x, 0, 0]); joint(`${s}Wrist`, `${s}LowerArm`, `${s}Hand`, [1.5 * x, -0.8, 0]);
    joint(`${s}Hip`, 'LowerTorso', `${s}UpperLeg`, [0.5 * x, -1, 0]); joint(`${s}Knee`, `${s}UpperLeg`, `${s}LowerLeg`, [0.5 * x, -2, 0]); joint(`${s}Ankle`, `${s}LowerLeg`, `${s}Foot`, [0.5 * x, -2.8, 0]);
  }
  for (const s of [-1, 1]) { const e = part(doc, id, 'Eye', { size: [0.22, 0.3, 0.1], at: M.mul(at, M.at([s * 0.28, 1.72, -0.61])), color: [25, 25, 30], loose: true, solid: false, material: 'SmoothPlastic' }); doc.create('WeldConstraint', e, { props: { Part0: pv('Ref', ids.Head!), Part1: pv('Ref', e) } }); }
  doc.create('Humanoid', id, { props: { RigType: pv('token', 1), HipHeight: pv('float', 2) } });
  doc.setProp(id, 'PrimaryPart', pv('Ref', ids.HumanoidRootPart!));
  return id;
}

export const terrainOf = (doc: SceneDoc) => { const ws = doc.service('Workspace')!; return doc.children(ws.id).find((c) => c.cls === 'Terrain') ?? doc.need(doc.create('Terrain', ws.id, { props: { Anchored: pv('bool', true) } })); };
export function landscape(doc: SceneDoc, l: Landscape): Voxels {
  const v = new Voxels();
  makeLandscape(v, l);
  doc.setProps(terrainOf(doc).id, { [VOXEL_PROP]: pv('BinaryString', v.toBase64()), SmoothGrid: null, PhysicsGrid: null });
  return v;
}
/** Walks outward in a spiral of random spots until `want` of them pass `ok`. */
export function scatter(l: Landscape, r: () => number, want: number, ok: (h: number, slope: number, x: number, z: number) => boolean, taken: Vec3[], gap: number, reach = 0.92): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < want * 90 && out.length < want; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (l.size / 2) * reach, x = Math.cos(a) * d, z = Math.sin(a) * d, h = groundHeight(l, x, z);
    const slope = Math.max(Math.abs(groundHeight(l, x + 4, z) - h), Math.abs(groundHeight(l, x, z + 4) - h)) / 4;
    if (!ok(h, slope, x, z) || taken.some((t) => Math.hypot(t[0] - x, t[2] - z) < gap)) continue;
    const p: Vec3 = [x, h, z];
    out.push(p); taken.push(p);
  }
  return out;
}
