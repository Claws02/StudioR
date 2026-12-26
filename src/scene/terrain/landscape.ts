import { materialIndex, Voxels } from './voxels';

export interface Landscape { kind: 'island' | 'hills' | 'desert' | 'snow'; size: number; height: number; seed: number }
const hash = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 974634777) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const ease = (t: number) => t * t * (3 - 2 * t);
export function valueNoise(x: number, y: number, s: number) {
  const ix = Math.floor(x), iy = Math.floor(y), u = ease(x - ix), v = ease(y - iy);
  return (hash(ix, iy, s) * (1 - u) + hash(ix + 1, iy, s) * u) * (1 - v) + (hash(ix, iy + 1, s) * (1 - u) + hash(ix + 1, iy + 1, s) * u) * v;
}
export const fbm = (x: number, y: number, s: number, o = 5) => { let a = 0, k = 0.5, t = 0; for (let i = 0; i < o; i++) { a += valueNoise(x, y, s + i * 17) * k; t += k; x *= 2.03; y *= 2.03; k *= 0.5; } return a / t; };

/** Ground height in studs at a point, before it becomes voxels. Sea level is 0 for islands. */
export function groundHeight(l: Landscape, x: number, z: number): number {
  const s = l.size / 2, r = Math.hypot(x, z) / s, n = fbm(x / 90 + 50, z / 90 + 50, l.seed), ridge = 1 - Math.abs(fbm(x / 140 + 9, z / 140 + 9, l.seed + 99) * 2 - 1);
  if (l.kind === 'island') {
    const edge = 1 - r - (fbm(x / 70, z / 70, l.seed + 5) - 0.5) * 0.5;
    const land = Math.max(-1, Math.min(1, edge * 2.2));
    if (land < 0) return land * 18;
    // A wide flat beach and meadow, then a hill off to one side.
    const hill = Math.max(0, 1 - Math.hypot(x + s * 0.32, z + s * 0.32) / (s * 0.62));
    return 2 + Math.min(land * 3, 1) * 5 + n * 5 * land + ease(hill) * l.height * (0.55 + ridge * 0.45);
  }
  if (l.kind === 'desert') return 3 + n * l.height * 0.25 + Math.abs(Math.sin(x / 34 + n * 5)) * 5;
  return 4 + ease(n) * l.height * (l.kind === 'snow' ? 0.8 + ridge * 0.5 : 0.7);
}

/** Fills voxels with a natural-looking landscape. The same settings always give the same ground. */
export function makeLandscape(v: Voxels, l: Landscape) {
  const half = Math.ceil(l.size / 8), id = materialIndex;
  const top = l.kind === 'desert' ? id('Sand') : l.kind === 'snow' ? id('Snow') : id('Grass'), under = l.kind === 'desert' ? id('Sandstone') : id('Ground'), rock = id('Rock'), sand = id('Sand'), water = id('Water');
  for (let z = -half; z < half; z++) for (let x = -half; x < half; x++) {
    const wx = (x + 0.5) * 4, wz = (z + 0.5) * 4;
    const h = groundHeight(l, wx, wz), slope = Math.hypot(groundHeight(l, wx + 4, wz) - h, groundHeight(l, wx, wz + 4) - h) / 4;
    const cell = Math.floor(h / 4), low = l.kind === 'island' ? -6 : -3;
    if (l.kind === 'island' && h < -16) { continue; }
    for (let y = low; y <= cell; y++) {
      const depth = cell - y;
      // Steep ground shows more of its side, so the top layer has to be thicker there.
      const skin = 1 + Math.ceil(slope * 1.6);
      let m = depth > skin ? (depth > skin + 2 ? rock : under) : slope > 1.15 ? rock : top;
      if (l.kind === 'island' && h < 5 && depth <= 1) m = sand;
      if (l.kind === 'hills' && h > l.height * 0.62 && depth <= 1 && slope > 0.5) m = rock;
      const fill = y === cell ? Math.max(0.12, (h - y * 4) / 4) : 1;
      v.set(x, y, z, m, Math.round(Math.min(1, fill) * 255));
    }
    if (l.kind === 'island') for (let y = Math.max(cell + 1, -4); y < 0; y++) v.set(x, y, z, water, 255);
  }
  if (l.kind === 'island') {
    // Open sea around the shore.
    const sea = half + 24;
    for (let z = -sea; z < sea; z++) for (let x = -sea; x < sea; x++) {
      if (Math.hypot(x, z) > sea) continue;
      if (v.get(x, -1, z)[0] === 0) { v.set(x, -1, z, water, 255); if (v.get(x, -2, z)[0] === 0) v.set(x, -2, z, water, 255); if (v.get(x, -4, z)[0] === 0) v.set(x, -4, z, sand, 255); if (v.get(x, -3, z)[0] === 0) v.set(x, -3, z, water, 255); }
    }
  }
}
