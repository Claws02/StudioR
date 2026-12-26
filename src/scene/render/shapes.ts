import * as THREE from 'three';
import type { Tree } from '../tree';
import type { Node } from '../doc';

/** Unit-size shapes: every part is one of these, stretched to its Size. */
export type Shape = 'block' | 'ball' | 'cylinder' | 'wedge' | 'corner' | 'truss' | 'head' | 'capsule' | 'cone' | 'ballS' | 'cylinderS';

function solid(faces: number[][][]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const f of faces) {
    const [a, b, c] = f as [number[], number[], number[]];
    const u = new THREE.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!), v = new THREE.Vector3(c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!);
    const n = u.cross(v).normalize();
    for (let i = 1; i + 1 < f.length; i++) for (const p of [f[0]!, f[i]!, f[i + 1]!]) { pos.push(...p); nor.push(n.x, n.y, n.z); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const h = 0.5;
/** Roblox's wedge: full height at the back (+Z), sloping down to the front (−Z). */
const wedge = () => solid([
  [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]], [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]], [[-h, -h, -h], [-h, h, h], [h, h, h], [h, -h, -h]],
  [[-h, -h, -h], [-h, -h, h], [-h, h, h]], [[h, -h, -h], [h, h, h], [h, -h, h]],
]);
/** Corner wedge: its one high point is at +X, −Z. */
const corner = () => solid([
  [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]], [[h, -h, -h], [h, h, -h], [h, -h, h]], [[-h, -h, -h], [h, h, -h], [h, -h, -h]], [[-h, -h, h], [h, -h, h], [h, h, -h]], [[-h, -h, -h], [-h, -h, h], [h, h, -h]],
]);
function truss() {
  const g: THREE.BufferGeometry[] = [];
  const bar = (x: number, y: number, z: number, w: number, hh: number, d: number, r = 0) => { const b = new THREE.BoxGeometry(w, hh, d); if (r) b.rotateZ(r); b.translate(x, y, z); g.push(b); };
  for (const x of [-0.44, 0.44]) for (const z of [-0.44, 0.44]) bar(x, 0, z, 0.12, 1, 0.12);
  for (const y of [-0.4, 0, 0.4]) { for (const z of [-0.44, 0.44]) bar(0, y, z, 0.88, 0.07, 0.08); for (const x of [-0.44, 0.44]) bar(x, y, 0, 0.08, 0.07, 0.88); }
  return merge(g);
}
function merge(list: THREE.BufferGeometry[]) {
  const pos: number[] = [], nor: number[] = [];
  for (const x of list) { const n = x.toNonIndexed(); pos.push(...(n.attributes.position!.array as Float32Array)); nor.push(...(n.attributes.normal!.array as Float32Array)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const make: Record<Shape, () => THREE.BufferGeometry> = {
  block: () => new THREE.BoxGeometry(1, 1, 1),
  ball: () => new THREE.SphereGeometry(0.5, 28, 18),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 28).rotateZ(-Math.PI / 2),
  // Berries, buttons and posts do not need a hundred sides.
  ballS: () => new THREE.SphereGeometry(0.5, 12, 8),
  cylinderS: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12).rotateZ(-Math.PI / 2),
  wedge, corner, truss,
  head: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 24, 1),
  capsule: () => new THREE.CapsuleGeometry(0.25, 0.5, 6, 20),
  cone: () => new THREE.ConeGeometry(0.5, 1, 24),
};
const cache = new Map<Shape, THREE.BufferGeometry>();
export function geometryOf(s: Shape) { let g = cache.get(s); if (!g) { g = make[s](); g.deleteAttribute('uv'); cache.set(s, g); } return g; }

export interface PartShape { shape: Shape; /** multiplies Size */ scale: [number, number, number] | null; offset: [number, number, number] | null; uniform: 'ball' | 'cylinder' | null }
const PLAIN: PartShape = { shape: 'block', scale: null, offset: null, uniform: null };

/** Which shape a part draws as, including a SpecialMesh inside it. */
export function shapeOf(tree: Tree, n: Node): PartShape {
  let base: PartShape = PLAIN;
  if (n.cls === 'WedgePart') base = { ...PLAIN, shape: 'wedge' };
  else if (n.cls === 'CornerWedgePart') base = { ...PLAIN, shape: 'corner' };
  else if (n.cls === 'TrussPart') base = { ...PLAIN, shape: 'truss' };
  else if (n.cls === 'Part' || n.cls === 'SpawnLocation' || n.cls === 'Seat' || n.cls === 'VehicleSeat') {
    const s = n.props.Shape?.v;
    if (s === 0) base = { ...PLAIN, shape: 'ball', uniform: 'ball' };
    else if (s === 2) base = { ...PLAIN, shape: 'cylinder', uniform: 'cylinder' };
    else if (s === 3) base = { ...PLAIN, shape: 'wedge' };
    else if (s === 4) base = { ...PLAIN, shape: 'corner' };
    else if (s === 5) base = { ...PLAIN, shape: 'capsule' };
  }
  for (const c of n.children) {
    const m = tree.get(c);
    if (!m || (m.cls !== 'SpecialMesh' && m.cls !== 'BlockMesh' && m.cls !== 'CylinderMesh')) continue;
    const kind = m.cls === 'SpecialMesh' ? (tree.prop(m.id, 'MeshType')?.v as number) : m.cls === 'CylinderMesh' ? 4 : 6;
    const scale = (tree.prop(m.id, 'Scale')?.v as [number, number, number] | undefined) ?? [1, 1, 1];
    const offset = (tree.prop(m.id, 'Offset')?.v as [number, number, number] | undefined) ?? [0, 0, 0];
    const shape: Shape = kind === 3 ? 'ball' : kind === 2 ? 'wedge' : kind === 0 ? 'head' : kind === 4 ? 'cylinder' : kind === 11 ? 'corner' : base.shape;
    return { shape, scale: [scale[0], scale[1], scale[2]], offset, uniform: null };
  }
  return base;
}
