import { ByteReader, ByteWriter, fromBase64, toBase64 } from '@/shared/bytes';
import { apply, inverse } from '@/shared/cframe';
import type { CFrameArray as CF, Props, Vec3 } from '../values/types';

/** Terrain is a grid of 4-stud cells. A cell holds one material and how full it is. */
export const CELL = 4;
export const CHUNK = 32;
const VOL = CHUNK ** 3;

/** Materials in the order Roblox lists them for terrain colours, with Air and Water first. */
export const TERRAIN_MATERIALS = [
  'Air', 'Water', 'Grass', 'Slate', 'Concrete', 'Brick', 'Sand', 'WoodPlanks', 'Rock', 'Glacier', 'Snow', 'Sandstone', 'Mud', 'Basalt', 'Ground', 'CrackedLava', 'Asphalt', 'Cobblestone', 'Ice', 'LeafyGrass', 'Salt', 'Limestone', 'Pavement',
] as const;
export const AIR = 0, WATER = 1;
export const materialIndex = (name: string) => { const i = (TERRAIN_MATERIALS as readonly string[]).indexOf(name); return i < 0 ? 2 : i; };

export interface Chunk { x: number; y: number; z: number; mat: Uint8Array; occ: Uint8Array }

/** Where StudioR keeps edited terrain on the Terrain instance. Not a Roblox property: exports turn it into a build script. */
export const VOXEL_PROP = 'StudioRVoxels';

const idx = (x: number, y: number, z: number) => x + CHUNK * (z + CHUNK * y);
const floorDiv = (a: number) => Math.floor(a / CHUNK);

export class Voxels {
  readonly chunks = new Map<string, Chunk>();
  /** Chunks changed since a view last asked. */
  readonly dirty = new Set<string>();

  static fromProps(props: Readonly<Props>): Voxels {
    const own = props[VOXEL_PROP];
    if (own && own.t === 'BinaryString') return Voxels.decode(fromBase64(own.v));
    const grid = props.SmoothGrid;
    if (grid && (grid.t === 'BinaryString' || grid.t === 'SharedString') && grid.v) return decodeSmoothGrid(fromBase64(grid.v)) ?? new Voxels();
    return new Voxels();
  }

  get(x: number, y: number, z: number): [mat: number, occ: number] {
    const c = this.chunks.get(`${floorDiv(x)},${floorDiv(y)},${floorDiv(z)}`);
    if (!c) return [AIR, 0];
    const i = idx(x - c.x * CHUNK, y - c.y * CHUNK, z - c.z * CHUNK);
    return [c.mat[i]!, c.occ[i]!];
  }
  set(x: number, y: number, z: number, mat: number, occ: number) {
    const cx = floorDiv(x), cy = floorDiv(y), cz = floorDiv(z), key = `${cx},${cy},${cz}`;
    let c = this.chunks.get(key);
    if (!c) {
      if (mat === AIR || occ === 0) return;
      c = { x: cx, y: cy, z: cz, mat: new Uint8Array(VOL), occ: new Uint8Array(VOL) };
      this.chunks.set(key, c);
    }
    const i = idx(x - cx * CHUNK, y - cy * CHUNK, z - cz * CHUNK);
    if (occ === 0) mat = AIR;
    c.mat[i] = mat;
    c.occ[i] = mat === AIR ? 0 : occ;
    this.dirty.add(key);
  }
  clear() { for (const k of this.chunks.keys()) this.dirty.add(k); this.chunks.clear(); }
  get empty() { return this.chunks.size === 0; }
  get cells() { let n = 0; for (const c of this.chunks.values()) for (const m of c.mat) if (m) n++; return n; }

  // ------------------------------------------------------------ filling, with the same shapes Terrain:Fill* takes
  /** `inside` gives a signed distance in studs, negative inside. */
  private fill(lo: Vec3, hi: Vec3, distance: (p: Vec3) => number, mat: number) {
    const a = lo.map((v) => Math.floor(v / CELL) - 1), b = hi.map((v) => Math.floor(v / CELL) + 1);
    for (let y = a[1]!; y <= b[1]!; y++) for (let z = a[2]!; z <= b[2]!; z++) for (let x = a[0]!; x <= b[0]!; x++) {
      const d = distance([(x + 0.5) * CELL, (y + 0.5) * CELL, (z + 0.5) * CELL]);
      const cover = Math.round(Math.max(0, Math.min(1, 0.5 - d / CELL)) * 255);
      if (!cover) continue;
      const [m, o] = this.get(x, y, z);
      if (mat === AIR) { if (m) this.set(x, y, z, m, Math.min(o, 255 - cover)); }
      else this.set(x, y, z, cover >= 128 || !m ? mat : m, m && m !== WATER ? Math.max(o, cover) : cover);
    }
  }
  private boxed(c: CF, s: Vec3): [Vec3, Vec3] {
    const h = (i: number) => (Math.abs(c[3 + i * 3]!) * s[0] + Math.abs(c[4 + i * 3]!) * s[1] + Math.abs(c[5 + i * 3]!) * s[2]) / 2;
    return [[c[0] - h(0), c[1] - h(1), c[2] - h(2)], [c[0] + h(0), c[1] + h(1), c[2] + h(2)]];
  }
  fillBlock(c: CF, s: Vec3, material: string) {
    const inv = inverse(c);
    this.fill(...this.boxed(c, s), (p) => { const q = apply(inv, p); return Math.max(Math.abs(q[0]) - s[0] / 2, Math.abs(q[1]) - s[1] / 2, Math.abs(q[2]) - s[2] / 2); }, materialIndex(material));
  }
  fillBall(p: Vec3, r: number, material: string) {
    this.fill([p[0] - r, p[1] - r, p[2] - r], [p[0] + r, p[1] + r, p[2] + r], (q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) - r, materialIndex(material));
  }
  fillCylinder(c: CF, h: number, r: number, material: string) {
    const inv = inverse(c);
    this.fill(...this.boxed(c, [r * 2, h, r * 2]), (p) => { const q = apply(inv, p); return Math.max(Math.abs(q[1]) - h / 2, Math.hypot(q[0], q[2]) - r); }, materialIndex(material));
  }
  fillWedge(c: CF, s: Vec3, material: string) {
    const inv = inverse(c), l = Math.hypot(s[1], s[2]) || 1;
    this.fill(...this.boxed(c, s), (p) => {
      const q = apply(inv, p);
      return Math.max(Math.abs(q[0]) - s[0] / 2, -q[1] - s[1] / 2, q[2] - s[2] / 2, (q[1] * s[2] - q[2] * s[1]) / l);
    }, materialIndex(material));
  }
  /** Brush strokes: raise, lower, smooth or repaint around a point. */
  sculpt(p: Vec3, r: number, tool: 'grow' | 'erode' | 'smooth' | 'paint' | 'flatten', material: string, strength = 0.5) {
    const m = materialIndex(material);
    const n = Math.ceil(r / CELL) + 1, c = p.map((v) => Math.floor(v / CELL)) as Vec3;
    const next: [number, number, number, number, number][] = [];
    for (let y = c[1] - n; y <= c[1] + n; y++) for (let z = c[2] - n; z <= c[2] + n; z++) for (let x = c[0] - n; x <= c[0] + n; x++) {
      const d = Math.hypot((x + 0.5) * CELL - p[0], (y + 0.5) * CELL - p[1], (z + 0.5) * CELL - p[2]);
      if (d > r) continue;
      const k = (1 - (d / r) ** 2) * strength;
      const [mat, occ] = this.get(x, y, z);
      if (tool === 'paint') { if (mat && mat !== WATER) next.push([x, y, z, m, occ]); continue; }
      let sum = 0, near = 0;
      for (const [dx, dy, dz] of SIDES) { const [nm, no] = this.get(x + dx, y + dy, z + dz); if (nm && nm !== WATER) { sum += no; near = nm; } }
      const solid = mat === WATER ? 0 : occ;
      if (tool === 'grow') { if (sum > 0 || solid) next.push([x, y, z, solid ? mat : m, Math.min(255, Math.round(solid + k * 255 * (sum / 1530 + 0.35)))]); }
      else if (tool === 'erode') { if (solid) next.push([x, y, z, mat, Math.max(0, Math.round(solid - k * 255 * (1.2 - sum / 1530)))]); }
      else if (tool === 'smooth') { const v = Math.round(solid + (sum / 6 - solid) * k); if (v !== solid) next.push([x, y, z, solid ? mat : near || m, v]); }
      else { const top = Math.max(0, Math.min(1, (p[1] - y * CELL) / CELL)) * 255; next.push([x, y, z, solid ? mat : near || m, Math.round(solid + (top - solid) * Math.min(1, k * 2))]); }
    }
    for (const v of next) this.set(...v);
  }

  /** The highest solid surface under a point, or null. */
  heightAt(x: number, z: number): number | null {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    let best: number | null = null;
    for (const c of this.chunks.values()) {
      if (floorDiv(cx) !== c.x || floorDiv(cz) !== c.z) continue;
      for (let y = CHUNK - 1; y >= 0; y--) {
        const i = idx(cx - c.x * CHUNK, y, cz - c.z * CHUNK);
        if (c.mat[i]! > WATER && c.occ[i]! > 0) { const h = (c.y * CHUNK + y) * CELL + (c.occ[i]! / 255) * CELL; if (best === null || h > best) best = h; break; }
      }
    }
    return best;
  }

  // ------------------------------------------------------------ StudioR's own compact form
  /** "SRV1", chunk count, then per chunk: position (int16 ×3) and runs of [material, occupancy, length−1]. Order is x, then z, then y. */
  encode(): Uint8Array {
    const w = new ByteWriter();
    w.bytes(new Uint8Array([83, 82, 86, 49]));
    const list = [...this.chunks.values()].filter((c) => c.mat.some((m) => m)).sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
    w.u32(list.length);
    for (const c of list) {
      const v = new DataView(new ArrayBuffer(6));
      v.setInt16(0, c.x, true); v.setInt16(2, c.y, true); v.setInt16(4, c.z, true);
      w.bytes(new Uint8Array(v.buffer));
      for (let i = 0; i < VOL;) {
        let n = 1;
        while (n < 256 && i + n < VOL && c.mat[i + n] === c.mat[i] && c.occ[i + n] === c.occ[i]) n++;
        w.bytes(new Uint8Array([c.mat[i]!, c.occ[i]!, n - 1]));
        i += n;
      }
    }
    return w.done();
  }
  static decode(b: Uint8Array): Voxels {
    const out = new Voxels();
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.length < 8 || b[0] !== 83 || b[3] !== 49) throw new Error('The terrain data is damaged');
    let p = 8;
    for (let k = v.getUint32(4, true); k > 0; k--) {
      const c: Chunk = { x: v.getInt16(p, true), y: v.getInt16(p + 2, true), z: v.getInt16(p + 4, true), mat: new Uint8Array(VOL), occ: new Uint8Array(VOL) };
      p += 6;
      for (let i = 0; i < VOL;) {
        const n = b[p + 2]! + 1;
        c.mat.fill(b[p]!, i, i + n);
        c.occ.fill(b[p + 1]!, i, i + n);
        i += n; p += 3;
      }
      out.chunks.set(`${c.x},${c.y},${c.z}`, c);
      out.dirty.add(`${c.x},${c.y},${c.z}`);
    }
    return out;
  }
  toBase64() { return toBase64(this.encode()); }
}
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

/**
 * Best-effort reader for Roblox's undocumented Terrain.SmoothGrid. It accepts the data only when every chunk fills
 * exactly 32³ cells and every byte is used, so a wrong guess gives null instead of wrong ground. Used for display;
 * the original bytes are what gets exported.
 */
export function decodeSmoothGrid(b: Uint8Array): Voxels | null {
  if (b.length < 2 || b[0] !== 1 || b[1] !== 5) return null;
  const out = new Voxels();
  const r = new ByteReader(b);
  try {
    r.bytes(2);
    const at = [0, 0, 0];
    while (r.pos < b.length) {
      const d = r.bytes(12);
      // Three big-endian int32 deltas with their bytes interleaved.
      for (let k = 0; k < 3; k++) at[k]! += (d[k]! << 24) | (d[3 + k]! << 16) | (d[6 + k]! << 8) | d[9 + k]!;
      const c: Chunk = { x: at[0]!, y: at[1]!, z: at[2]!, mat: new Uint8Array(VOL), occ: new Uint8Array(VOL) };
      if (at.some((v) => Math.abs(v) > 512)) return null;
      let i = 0;
      while (i < VOL) {
        const lead = r.u8();
        const m = lead & 63;
        const o = lead & 64 ? r.u8() : 255;
        const n = lead & 128 ? r.u8() + 1 : 1;
        if (m >= TERRAIN_MATERIALS.length || i + n > VOL) return null;
        if (m !== AIR) { c.mat.fill(m, i, i + n); c.occ.fill(o, i, i + n); }
        i += n;
      }
      const key = at.join();
      if (out.chunks.has(key)) return null;
      out.chunks.set(key, c);
      out.dirty.add(key);
    }
  } catch { return null; }
  return out;
}
