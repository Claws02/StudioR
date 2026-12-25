import type { Vec3 } from '../values/types';
import { AIR, CELL, CHUNK, type Chunk, Voxels, WATER } from './voxels';

export interface TerrainMesh { key: string; positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array; water: boolean }

/** Studio's default Terrain.MaterialColors, read from a baseplate it saved. Index follows TERRAIN_MATERIALS. */
export const TERRAIN_COLORS: Vec3[] = [
  [0, 0, 0], [12, 84, 92], [111, 126, 62], [88, 89, 86], [152, 152, 152], [138, 97, 73], [207, 203, 167], [172, 148, 108], [99, 100, 102], [221, 228, 229], [235, 253, 255], [148, 124, 95], [121, 112, 98], [75, 74, 74], [140, 130, 104], [255, 24, 67],
  [80, 84, 84], [134, 134, 118], [204, 210, 223], [106, 134, 64], [255, 255, 254], [255, 243, 192], [143, 144, 135],
];

const N = CHUNK + 1;
const EMPTY = new Uint8Array(CHUNK ** 3);
/** Turns voxels into smooth triangles with surface nets: one vertex per cell the surface passes through. */
export function meshChunk(v: Voxels, c: Chunk, water: boolean): TerrainMesh | null {
  // Field sampled at cell centres, with one neighbour cell on the low side so chunks join without a seam.
  const S = N + 1, field = new Float32Array(S ** 3), mats = new Uint8Array(S ** 3);
  const at = (x: number, y: number, z: number) => x + S * (z + S * y);
  const ox = c.x * CHUNK - 1, oy = c.y * CHUNK - 1, oz = c.z * CHUNK - 1;
  let any = false;
  const near: (Chunk | undefined)[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) near.push(dx || dy || dz ? v.chunks.get(`${c.x + dx},${c.y + dy},${c.z + dz}`) : c);
  if (near.every((n) => !n || n.mat === EMPTY)) return null;
  const side = (k: number) => (k < 1 ? 0 : k > CHUNK ? 2 : 1), wrap = (k: number) => (k - 1 + CHUNK) % CHUNK;
  for (let y = 0; y < S; y++) for (let z = 0; z < S; z++) for (let x = 0; x < S; x++) {
    const from = near[side(x) + 3 * (side(z) + 3 * side(y))];
    if (!from) continue;
    const cell = wrap(x) + CHUNK * (wrap(z) + CHUNK * wrap(y)), m = from.mat[cell]!, o = from.occ[cell]!;
    const on = water ? m === WATER || (m !== AIR && nearWater(v, ox + x, oy + y, oz + z)) : m > WATER;
    if (!on) continue;
    field[at(x, y, z)] = water && m !== WATER ? 1 : o / 255;
    mats[at(x, y, z)] = m;
    any = true;
  }
  if (!any) return null;
  const vert = new Int32Array(S ** 3).fill(-1);
  const pos: number[] = [], nor: number[] = [], col: number[] = [], ind: number[] = [];
  const corner = [0, 1, S, S + 1, S * S, S * S + 1, S * S + S, S * S + S + 1];
  const off = [[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1], [0, 1, 0], [1, 1, 0], [0, 1, 1], [1, 1, 1]] as const;
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  const ISO = 0.5;
  for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const i = at(x, y, z);
    let mask = 0;
    for (let k = 0; k < 8; k++) if (field[i + corner[k]!]! >= ISO) mask |= 1 << k;
    if (mask === 0 || mask === 255) continue;
    let px = 0, py = 0, pz = 0, n = 0;
    for (const [a, b] of edges) {
      const fa = field[i + corner[a]!]!, fb = field[i + corner[b]!]!;
      if (fa >= ISO === fb >= ISO) continue;
      const t = (ISO - fa) / (fb - fa), A = off[a]!, B = off[b]!;
      px += A[0] + (B[0] - A[0]) * t; py += A[1] + (B[1] - A[1]) * t; pz += A[2] + (B[2] - A[2]) * t; n++;
    }
    const f = (k: number) => field[i + corner[k]!]!;
    let gx = f(0) + f(2) + f(4) + f(6) - f(1) - f(3) - f(5) - f(7), gy = f(0) + f(1) + f(2) + f(3) - f(4) - f(5) - f(6) - f(7), gz = f(0) + f(1) + f(4) + f(5) - f(2) - f(3) - f(6) - f(7);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l; gy /= l; gz /= l;
    let m = 0, best = -1;
    for (let k = 0; k < 8; k++) { const q = f(k); if (q > best && mats[i + corner[k]!]) { best = q + (k > 3 ? 0.01 : 0); m = mats[i + corner[k]!]!; } }
    vert[i] = pos.length / 3;
    pos.push((ox + x + px / n + 0.5) * CELL, (oy + y + py / n + 0.5) * CELL, (oz + z + pz / n + 0.5) * CELL);
    nor.push(gx, gy, gz);
    const rgb = TERRAIN_COLORS[m] ?? TERRAIN_COLORS[2]!;
    col.push((rgb[0] / 255) ** 2.2, (rgb[1] / 255) ** 2.2, (rgb[2] / 255) ** 2.2);
  }
  // One quad for each grid edge that crosses the surface.
  const quad = (a: number, b: number, d: number, e: number, flip: boolean) => {
    const [i, j, k, m] = [vert[a]!, vert[b]!, vert[d]!, vert[e]!];
    if (i < 0 || j < 0 || k < 0 || m < 0) return;
    if (flip) ind.push(i, k, j, i, m, k); else ind.push(i, j, k, i, k, m);
  };
  const X = 1, Z = S, Y = S * S;
  for (let y = 1; y < N; y++) for (let z = 1; z < N; z++) for (let x = 1; x < N; x++) {
    const i = at(x, y, z), here = field[i]! >= ISO;
    if (here !== field[i + X]! >= ISO) quad(i - Y - Z, i - Y, i, i - Z, here);
    if (here !== field[i + Y]! >= ISO) quad(i - X - Z, i - Z, i, i - X, here);
    if (here !== field[i + Z]! >= ISO) quad(i - X - Y, i - X, i, i - Y, here);
  }
  if (!ind.length) return null;
  return { key: `${c.x},${c.y},${c.z}`, positions: new Float32Array(pos), normals: new Float32Array(nor), colors: new Float32Array(col), indices: new Uint32Array(ind), water };
}
function nearWater(v: Voxels, x: number, y: number, z: number) {
  for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]] as const) if (v.get(x + dx, y + dy, z + dz)[0] === WATER) return true;
  return false;
}

/** Chunks to mesh for a set of changed ones: a surface at a chunk's edge depends on, and may belong to, its neighbours. */
export function affected(dirty: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const k of dirty) {
    const [x, y, z] = k.split(',').map(Number) as Vec3;
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) out.add(`${x + dx},${y + dy},${z + dz}`);
  }
  return out;
}
/** A chunk with nothing in it can still own the surface where its neighbour begins. */
export function meshKey(v: Voxels, key: string, water: boolean): TerrainMesh | null {
  const [x, y, z] = key.split(',').map(Number) as Vec3;
  return meshChunk(v, v.chunks.get(key) ?? { x, y, z, mat: EMPTY, occ: EMPTY }, water);
}
export function meshVoxels(v: Voxels, o: { water: boolean }): TerrainMesh[] {
  const out: TerrainMesh[] = [];
  for (const k of affected(v.chunks.keys())) { const m = meshKey(v, k, false); if (m) out.push(m); if (o.water) { const w = meshKey(v, k, true); if (w) out.push(w); } }
  return out;
}
