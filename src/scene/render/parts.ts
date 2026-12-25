import * as THREE from 'three';
import { isA } from '../reflection';
import type { DocChange, Node } from '../doc';
import type { Tree } from '../tree';
import type { CFrameArray, Vec3 } from '../values/types';
import { geometryOf, type Shape, shapeOf } from './shapes';
import { LAYERS, layerOf, type MaterialAtlas } from './textures';

/** Roblox layout to a three.js matrix, stretched by the part's size. */
export function toMatrix(out: THREE.Matrix4, c: CFrameArray, sx = 1, sy = 1, sz = 1) {
  return out.set(c[3] * sx, c[4] * sy, c[5] * sz, c[0], c[6] * sx, c[7] * sy, c[8] * sz, c[1], c[9] * sx, c[10] * sy, c[11] * sz, c[2], 0, 0, 0, 1);
}
export const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** One draw call: every part with the same shape and the same kind of transparency. */
class Batch {
  mesh: THREE.InstancedMesh;
  ids: string[] = [];
  private tint!: THREE.InstancedBufferAttribute;
  private surf!: THREE.InstancedBufferAttribute;
  private size!: THREE.InstancedBufferAttribute;
  constructor(private shape: Shape, private material: THREE.Material, readonly clear: boolean, private shadow: boolean, private cap = 64) { this.mesh = this.build(cap); }
  private build(cap: number) {
    const g = geometryOf(this.shape).clone();
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.surf = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    g.setAttribute('aTint', this.tint); g.setAttribute('aSurf', this.surf); g.setAttribute('aSize', this.size);
    const m = new THREE.InstancedMesh(g, this.material, cap);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.castShadow = this.shadow && !this.clear;
    m.receiveShadow = true;
    m.renderOrder = this.clear ? 5 : 0;
    return m;
  }
  add(id: string): number {
    if (this.ids.length === this.cap) {
      const old = this.mesh, [t, s, z] = [this.tint, this.surf, this.size];
      this.cap *= 2;
      this.mesh = this.build(this.cap);
      (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array);
      (this.tint.array as Float32Array).set(t.array); (this.surf.array as Float32Array).set(s.array); (this.size.array as Float32Array).set(z.array);
      this.mesh.count = this.ids.length;
      old.parent?.add(this.mesh);
      old.removeFromParent();
      old.geometry.dispose();
      old.dispose();
    }
    this.ids.push(id);
    this.mesh.count = this.ids.length;
    return this.ids.length - 1;
  }
  /** Removes a slot by moving the last one into it. Returns the id that moved. */
  drop(slot: number): string | null {
    const last = this.ids.length - 1, moved = this.ids[last]!;
    if (slot !== last) {
      for (const a of [this.mesh.instanceMatrix, this.tint, this.surf, this.size]) { const n = a.itemSize; (a.array as Float32Array).copyWithin(slot * n, last * n, last * n + n); a.needsUpdate = true; }
      this.ids[slot] = moved;
    }
    this.ids.pop();
    this.mesh.count = this.ids.length;
    return slot === last ? null : moved;
  }
  place(slot: number, m: THREE.Matrix4) { m.toArray(this.mesh.instanceMatrix.array as Float32Array, slot * 16); this.mesh.instanceMatrix.needsUpdate = true; }
  look(slot: number, r: number, g: number, b: number, a: number, layer: number, shine: number, size: Vec3) {
    this.tint.setXYZW(slot, r, g, b, a); this.surf.setXY(slot, layer, shine); this.size.setXYZ(slot, ...size);
    this.tint.needsUpdate = this.surf.needsUpdate = this.size.needsUpdate = true;
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.dispose(); }
}

function partMaterial(atlas: MaterialAtlas, clear: boolean) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: clear, depthWrite: !clear });
  m.onBeforeCompile = (s) => {
    s.uniforms.uAtlas = { value: atlas.texture };
    s.uniforms.uLook = { value: atlas.params };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aTint; attribute vec2 aSurf; attribute vec3 aSize;
varying vec4 vTint; varying vec2 vSurf; varying vec3 vLocal; varying vec3 vFace; varying mat3 vTurn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vTint = aTint; vSurf = aSurf; vLocal = position * aSize; vFace = normal / max(aSize, vec3(1e-4));
mat3 turnM = mat3(instanceMatrix); vTurn = mat3(viewMatrix) * mat3(normalize(turnM[0]), normalize(turnM[1]), normalize(turnM[2]));`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uAtlas; uniform vec4 uLook[${LAYERS}];
varying vec4 vTint; varying vec2 vSurf; varying vec3 vLocal; varying vec3 vFace; varying mat3 vTurn;`)
      .replace('#include <map_fragment>', `
int layer = int(vSurf.x + 0.5);
vec4 look = uLook[layer];
vec3 an = abs(normalize(vFace));
vec3 wt = pow(an, vec3(8.0)); wt /= (wt.x + wt.y + wt.z);
vec3 tp = vLocal * look.z;
vec4 tx = texture(uAtlas, vec3(tp.zy, float(layer)));
vec4 ty = texture(uAtlas, vec3(tp.xz, float(layer)));
vec4 tz = texture(uAtlas, vec3(tp.xy, float(layer)));
float shade = tx.r * wt.x + ty.r * wt.y + tz.r * wt.z;
diffuseColor = vec4(vTint.rgb * pow(shade, 1.5), vTint.a);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(look.x, 0.03, vSurf.y);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(look.y, 0.9, vSurf.y);')
      .replace('#include <normal_fragment_maps>', `
vec3 sn = sign(vFace);
vec2 bx = tx.gb * 2.0 - 1.0, by = ty.gb * 2.0 - 1.0, bz = tz.gb * 2.0 - 1.0;
vec3 bend = vec3(0.0, bx.y, bx.x) * wt.x + vec3(by.x, 0.0, by.y) * wt.y + vec3(bz.x, bz.y, 0.0) * wt.z;
normal = normalize(normal + vTurn * bend * 0.8);`)
      .replace('#include <emissivemap_fragment>', `
if (look.w > 0.5 && look.w < 1.5) { totalEmissiveRadiance += vTint.rgb * 1.35; diffuseColor.rgb *= 0.25; }
if (look.w > 2.5) { float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0); totalEmissiveRadiance += vTint.rgb * rim * 1.5; diffuseColor.a *= 0.15 + rim; }`);
  };
  return m;
}

interface Slot { batch: Batch; at: number }

/** Draws every BasePart of a tree in a handful of draw calls and keeps up with its changes. */
export class PartsView {
  readonly group = new THREE.Group();
  private solid: THREE.Material;
  private clear: THREE.Material;
  private batches = new Map<string, Batch>();
  private slots = new Map<string, Slot>();
  /** Parts drawn some other way for now (hidden while the first-person camera is inside them). */
  readonly hidden = new Set<string>();
  private m = new THREE.Matrix4();

  constructor(private atlas: MaterialAtlas) { this.solid = partMaterial(atlas, false); this.clear = partMaterial(atlas, true); }

  sync(tree: Tree, c: Pick<DocChange, 'touched' | 'removed' | 'structural' | 'reset'>) {
    if (c.reset) { for (const b of this.batches.values()) b.dispose(); this.batches.clear(); this.slots.clear(); }
    for (const id of c.removed) this.remove(id);
    for (const id of c.touched) {
      const n = tree.get(id);
      if (!n) { this.remove(id); continue; }
      if (isA(n.cls, 'BasePart') && n.cls !== 'Terrain') this.update(tree, n, c.structural);
      else if (n.parent && (n.cls === 'SpecialMesh' || n.cls === 'BlockMesh' || n.cls === 'CylinderMesh')) { const p = tree.get(n.parent); if (p && isA(p.cls, 'BasePart')) this.update(tree, p, false); }
    }
  }
  private inWorld(tree: Tree, n: Node) {
    let x: Node | undefined = n;
    while (x?.parent && x.parent !== 'root') x = tree.get(x.parent);
    return x?.cls === 'Workspace';
  }
  private world = new Map<string, boolean>();
  update(tree: Tree, n: Node, structural: boolean) {
    let inside = this.world.get(n.id);
    if (inside === undefined || structural) { inside = this.inWorld(tree, n); this.world.set(n.id, inside); }
    const alpha = 1 - Math.max((tree.prop(n.id, 'Transparency')?.v as number) ?? 0, 0);
    if (!inside || alpha <= 0.004 || this.hidden.has(n.id)) { this.remove(n.id, true); return; }
    const mat = (tree.prop(n.id, 'Material')?.v as number) ?? 256;
    const glass = mat === 1568 || mat === 1584;
    const a = mat === 1568 ? alpha * 0.55 : alpha;
    const see = glass || alpha < 0.996;
    const { shape: base, scale, offset, uniform } = shapeOf(tree, n);
    const sz = tree.prop(n.id, 'Size')?.v as Vec3 | undefined, small = sz !== undefined && !scale && Math.min(sz[1], sz[2]) < 3;
    const shape = small && base === 'ball' ? 'ballS' : small && base === 'cylinder' ? 'cylinderS' : base;
    const shadow = tree.prop(n.id, 'CastShadow')?.v !== false;
    const key = `${shape}|${see ? 1 : 0}|${shadow ? 1 : 0}`;
    let s = this.slots.get(n.id);
    if (s && this.batches.get(key) !== s.batch) { this.remove(n.id, true); s = undefined; }
    if (!s) {
      let b = this.batches.get(key);
      if (!b) { b = new Batch(shape, see ? this.clear : this.solid, see, shadow); this.batches.set(key, b); this.group.add(b.mesh); }
      s = { batch: b, at: b.add(n.id) };
      this.slots.set(n.id, s);
    }
    const c = (tree.prop(n.id, 'CFrame')?.v as CFrameArray | undefined) ?? [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
    let size = ((tree.prop(n.id, 'Size')?.v as Vec3 | undefined) ?? [4, 1.2, 2]) as Vec3;
    if (uniform === 'ball') { const d = Math.min(...size); size = [d, d, d]; } else if (uniform === 'cylinder') { const d = Math.min(size[1], size[2]); size = [size[0], d, d]; }
    if (scale) size = [size[0] * scale[0], size[1] * scale[1], size[2] * scale[2]];
    toMatrix(this.m, c, ...size);
    if (offset) { this.m.elements[12]! += c[3] * offset[0] + c[4] * offset[1] + c[5] * offset[2]; this.m.elements[13]! += c[6] * offset[0] + c[7] * offset[1] + c[8] * offset[2]; this.m.elements[14]! += c[9] * offset[0] + c[10] * offset[1] + c[11] * offset[2]; }
    s.batch.place(s.at, this.m);
    const col = tree.prop(n.id, 'Color'), k = col?.t === 'Color3uint8' ? 255 : 1, rgb = (col?.v as Vec3 | undefined) ?? [163, 162, 165];
    const layer = layerOf(mat);
    this.atlas.use(layer);
    s.batch.look(s.at, linear(rgb[0] / k), linear(rgb[1] / k), linear(rgb[2] / k), a, layer, (tree.prop(n.id, 'Reflectance')?.v as number) ?? 0, size);
  }
  private remove(id: string, keepWorld = false) {
    if (!keepWorld) this.world.delete(id);
    const s = this.slots.get(id);
    if (!s) return;
    this.slots.delete(id);
    const moved = s.batch.drop(s.at);
    if (moved) this.slots.get(moved)!.at = s.at;
  }
  get drawn() { return this.slots.size; }
  dispose() { for (const b of this.batches.values()) b.dispose(); this.solid.dispose(); this.clear.dispose(); }
}
