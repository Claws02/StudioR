import * as THREE from 'three';

/**
 * Surface textures drawn by code. Roblox's own material images are not licensed for redistribution, so these are
 * original stand-ins: the right kind of surface, not the same picture.
 */
export const TEX = 256;

interface Look { rough: number; metal: number; /** studs per repeat */ tile: number; bump: number; draw: ((x: number, y: number) => number) | null }

// ---- tileable noise
const hash = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const smooth = (t: number) => t * t * (3 - 2 * t);
const mod = (a: number, n: number) => ((a % n) + n) % n;
function noise(x: number, y: number, n: number, s: number) {
  const fx = x * n, fy = y * n, ix = Math.floor(fx), iy = Math.floor(fy), u = smooth(fx - ix), v = smooth(fy - iy);
  const h = (a: number, b: number) => hash(mod(a, n), mod(b, n), s);
  return (h(ix, iy) * (1 - u) + h(ix + 1, iy) * u) * (1 - v) + (h(ix, iy + 1) * (1 - u) + h(ix + 1, iy + 1) * u) * v;
}
const fbm = (x: number, y: number, n: number, s: number, o = 4) => { let a = 0, k = 0.5, t = 0; for (let i = 0; i < o; i++) { a += noise(x, y, n << i, s + i) * k; t += k; k *= 0.5; } return a / t; };
/** Distance to the nearest and second-nearest random point, for stones. */
function cells(x: number, y: number, n: number, s: number): [number, number, number] {
  const fx = x * n, fy = y * n, ix = Math.floor(fx), iy = Math.floor(fy);
  let a = 9, b = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(ix + i, n), cy = mod(iy + j, n), px = ix + i + 0.15 + hash(cx, cy, s) * 0.7, py = iy + j + 0.15 + hash(cx, cy, s + 9) * 0.7;
    const d = Math.hypot(px - fx, py - fy);
    if (d < a) { b = a; a = d; id = hash(cx, cy, s + 17); } else if (d < b) b = d;
  }
  return [a, b, id];
}
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const joint = (d: number, w: number) => clamp(d / w);

function planks(x: number, y: number, rows: number, s: number) {
  const r = Math.floor(y * rows), fy = y * rows - r, off = hash(r, 0, s);
  const px = mod(x + off, 1);
  const grain = fbm(x * 1, y, 4, s + r, 3) * 0.3 + noise(x, y, 64, s) * 0.12 + Math.sin((y * rows * 9 + fbm(x, y, 4, s, 2) * 5) * 2) * 0.05;
  return (0.62 + hash(r, 1, s) * 0.16 + grain) * (0.35 + 0.65 * joint(Math.min(fy, 1 - fy), 0.05)) * (0.4 + 0.6 * joint(Math.min(px, 1 - px), 0.008));
}
function bricks(x: number, y: number, cols: number, rows: number, s: number, gap: number) {
  const r = Math.floor(y * rows), fx = mod(x * cols + (r % 2) * 0.5, cols), c = Math.floor(fx), u = fx - c, v = y * rows - r;
  const edge = Math.min(Math.min(u, 1 - u) * (rows / cols), Math.min(v, 1 - v));
  const m = joint(edge, gap);
  return m < 1 ? 0.5 + fbm(x, y, 32, s, 2) * 0.12 * m + m * 0.25 : 0.68 + hash(c, r, s) * 0.24 + fbm(x, y, 16, s, 3) * 0.16;
}
const stones = (x: number, y: number, n: number, s: number, gap: number) => { const [a, b, id] = cells(x, y, n, s); const e = joint(b - a, gap); return (0.3 + 0.7 * smooth(e)) * (0.7 + id * 0.24) + fbm(x, y, 16, s, 2) * 0.12 - 0.04; };

export const LOOKS: Record<number, Look> = {
  256: { rough: 0.55, metal: 0, tile: 8, bump: 0.1, draw: (x, y) => 0.95 + noise(x, y, 64, 1) * 0.05 }, // Plastic
  272: { rough: 0.42, metal: 0, tile: 8, bump: 0, draw: null }, // SmoothPlastic
  288: { rough: 0.3, metal: 0, tile: 8, bump: 0, draw: null }, // Neon
  512: { rough: 0.75, metal: 0, tile: 10, bump: 0.35, draw: (x, y) => 0.7 + fbm(x * 1, y, 4, 3, 3) * 0.18 + Math.sin((y * 14 + fbm(x, y, 3, 5, 3) * 7) * Math.PI) * 0.09 + noise(x, y, 96, 7) * 0.08 }, // Wood
  528: { rough: 0.78, metal: 0, tile: 10, bump: 0.7, draw: (x, y) => planks(x, y, 4, 11) }, // WoodPlanks
  784: { rough: 0.25, metal: 0, tile: 14, bump: 0.05, draw: (x, y) => { const v = Math.abs(fbm(x, y, 3, 21, 5) - 0.5) * 2; return 0.8 + Math.pow(v, 0.35) * 0.22; } }, // Marble
  788: { rough: 0.92, metal: 0, tile: 12, bump: 0.8, draw: (x, y) => { const [a, b] = cells(x, y, 7, 31); return 0.62 + smooth(joint(b - a, 0.2)) * 0.2 + fbm(x, y, 12, 32) * 0.2; } }, // Basalt
  800: { rough: 0.85, metal: 0, tile: 12, bump: 0.8, draw: (x, y) => { const f = fbm(x, y, 4, 41, 5); return 0.6 + Math.floor(f * 7) / 7 * 0.35 + noise(x, y, 64, 42) * 0.1; } }, // Slate
  804: { rough: 0.95, metal: 0, tile: 20, bump: 1, draw: (x, y) => { const [a, b] = cells(x, y, 4, 51); return (0.35 + 0.65 * smooth(joint(b - a, 0.09))) * (0.72 + fbm(x, y, 8, 52) * 0.36); } }, // CrackedLava
  816: { rough: 0.9, metal: 0, tile: 12, bump: 0.35, draw: (x, y) => 0.76 + fbm(x, y, 6, 61, 5) * 0.2 + noise(x, y, 100, 62) * 0.08 }, // Concrete
  820: { rough: 0.92, metal: 0, tile: 12, bump: 0.6, draw: (x, y) => 0.72 + fbm(x, y, 5, 71, 5) * 0.32 }, // Limestone
  832: { rough: 0.35, metal: 0, tile: 8, bump: 0.05, draw: (x, y) => 0.66 + cells(x, y, 22, 81)[2] * 0.28 + noise(x, y, 80, 82) * 0.1 }, // Granite
  836: { rough: 0.9, metal: 0, tile: 12, bump: 0.6, draw: (x, y) => bricks(x, y, 3, 3, 91, 0.02) }, // Pavement
  848: { rough: 0.9, metal: 0, tile: 8, bump: 0.9, draw: (x, y) => bricks(x, y, 4, 8, 101, 0.07) }, // Brick
  864: { rough: 0.85, metal: 0, tile: 6, bump: 0.9, draw: (x, y) => stones(x, y, 10, 111, 0.35) }, // Pebble
  880: { rough: 0.9, metal: 0, tile: 10, bump: 1, draw: (x, y) => stones(x, y, 6, 121, 0.28) }, // Cobblestone
  896: { rough: 0.95, metal: 0, tile: 18, bump: 1, draw: (x, y) => 0.55 + fbm(x, y, 3, 131, 6) * 0.55 }, // Rock
  912: { rough: 0.95, metal: 0, tile: 14, bump: 0.8, draw: (x, y) => 0.68 + Math.sin((y * 9 + fbm(x, y, 3, 141, 3) * 2.4) * Math.PI) * 0.08 + fbm(x, y, 8, 142) * 0.28 }, // Sandstone
  1040: { rough: 0.7, metal: 0.55, tile: 10, bump: 0.6, draw: (x, y) => 0.5 + Math.pow(fbm(x, y, 5, 151, 5), 1.2) * 0.75 }, // CorrodedMetal
  1056: { rough: 0.38, metal: 0.85, tile: 4, bump: 0.9, draw: (x, y) => { const u = mod(x * 8, 2), v = mod(y * 8, 2), k = (u < 1) === (v < 1), a = mod(u, 1) - 0.5, b = mod(v, 1) - 0.5, p = k ? a + b : a - b, q = k ? a - b : a + b; return 0.76 + (Math.abs(p) < 0.13 && Math.abs(q) < 0.55 ? 0.22 : 0); } }, // DiamondPlate
  1072: { rough: 0.22, metal: 0.95, tile: 6, bump: 0.8, draw: (x, y) => 0.7 + cells(x, y, 14, 161)[2] * 0.3 }, // Foil
  1088: { rough: 0.4, metal: 0.85, tile: 8, bump: 0.12, draw: (x, y) => 0.84 + noise(x, y * 1, 128, 171) * 0.05 + noise(x * 0, y, 128, 172) * 0.1 }, // Metal
  1280: { rough: 0.95, metal: 0, tile: 9, bump: 0.7, draw: (x, y) => 0.58 + fbm(x, y, 20, 181, 4) * 0.42 + fbm(x, y, 3, 182, 2) * 0.12 }, // Grass
  1284: { rough: 0.95, metal: 0, tile: 9, bump: 0.8, draw: (x, y) => 0.5 + cells(x, y, 18, 191)[2] * 0.3 + fbm(x, y, 16, 192, 3) * 0.26 }, // LeafyGrass
  1296: { rough: 0.95, metal: 0, tile: 14, bump: 0.4, draw: (x, y) => 0.82 + fbm(x, y, 40, 201, 2) * 0.12 + Math.sin((y * 6 + fbm(x, y, 2, 202, 3) * 3) * 2 * Math.PI) * 0.04 }, // Sand
  1312: { rough: 0.95, metal: 0, tile: 4, bump: 0.6, draw: (x, y) => 0.72 + (Math.floor(x * 48) % 2 === Math.floor(y * 48) % 2 ? 0.14 : 0) + noise(x, y, 48, 211) * 0.12 }, // Fabric
  1328: { rough: 0.85, metal: 0, tile: 16, bump: 0.35, draw: (x, y) => 0.9 + fbm(x, y, 6, 221, 4) * 0.12 }, // Snow
  1344: { rough: 0.8, metal: 0, tile: 16, bump: 0.6, draw: (x, y) => 0.6 + fbm(x, y, 5, 231, 5) * 0.4 }, // Mud
  1360: { rough: 0.95, metal: 0, tile: 14, bump: 0.7, draw: (x, y) => 0.6 + fbm(x, y, 7, 241, 5) * 0.44 }, // Ground
  1376: { rough: 0.95, metal: 0, tile: 10, bump: 0.5, draw: (x, y) => 0.68 + noise(x, y, 90, 251) * 0.26 + fbm(x, y, 5, 252, 3) * 0.12 }, // Asphalt
  1392: { rough: 0.7, metal: 0, tile: 10, bump: 0.5, draw: (x, y) => 0.84 + cells(x, y, 16, 261)[2] * 0.14 }, // Salt
  1536: { rough: 0.12, metal: 0, tile: 16, bump: 0.12, draw: (x, y) => 0.86 + Math.pow(Math.abs(fbm(x, y, 4, 271, 4) - 0.5) * 2, 0.5) * 0.16 }, // Ice
  1552: { rough: 0.35, metal: 0, tile: 18, bump: 0.5, draw: (x, y) => 0.76 + fbm(x, y, 4, 281, 5) * 0.28 }, // Glacier
  1568: { rough: 0.06, metal: 0, tile: 8, bump: 0, draw: null }, // Glass
  1584: { rough: 0.3, metal: 0, tile: 8, bump: 0, draw: null }, // ForceField
  2304: { rough: 0.95, metal: 0, tile: 8, bump: 0.2, draw: (x, y) => 0.84 + Math.sin(y * 60 * Math.PI) * 0.02 + fbm(x, y, 12, 291, 3) * 0.12 }, // Cardboard
  2305: { rough: 1, metal: 0, tile: 5, bump: 0.8, draw: (x, y) => 0.66 + noise(x, y, 110, 301) * 0.26 + fbm(x, y, 6, 302, 2) * 0.1 }, // Carpet
  2306: { rough: 0.2, metal: 0, tile: 8, bump: 0.6, draw: (x, y) => { const u = mod(x * 4, 1), v = mod(y * 4, 1), m = joint(Math.min(u, 1 - u, v, 1 - v), 0.03); return 0.6 + 0.4 * m; } }, // CeramicTiles
  2307: { rough: 0.8, metal: 0, tile: 8, bump: 1.2, draw: (x, y) => { const r = Math.floor(y * 4), v = y * 4 - r; return (0.62 + Math.abs(Math.sin(x * 8 * Math.PI)) * 0.3) * (0.7 + 0.3 * v) + hash(Math.floor(x * 8), r, 311) * 0.08; } }, // ClayRoofTiles
  2308: { rough: 0.95, metal: 0, tile: 8, bump: 0.9, draw: (x, y) => { const v = mod(y * 8, 1); return bricks(x, y, 4, 8, 321, 0.03) * (0.75 + 0.25 * v); } }, // RoofShingles
  2309: { rough: 0.5, metal: 0, tile: 5, bump: 0.5, draw: (x, y) => { const [a, b] = cells(x, y, 26, 331); return 0.76 + joint(b - a, 0.3) * 0.18; } }, // Leather
  2310: { rough: 0.95, metal: 0, tile: 12, bump: 0.25, draw: (x, y) => 0.88 + fbm(x, y, 8, 341, 4) * 0.14 }, // Plaster
  2311: { rough: 0.7, metal: 0, tile: 6, bump: 0.15, draw: (x, y) => 0.9 + noise(x, y, 70, 351) * 0.06 }, // Rubber
};
const ORDER = Object.keys(LOOKS).map(Number);
export const layerOf = (material: number) => Math.max(0, ORDER.indexOf(material));
export const LAYERS = ORDER.length;

/** One layer: brightness, and a normal map from the same height field. */
function paint(out: Uint8Array, layer: number) {
  const look = LOOKS[ORDER[layer]!]!;
  const o = layer * TEX * TEX * 4;
  if (!look.draw) { for (let i = 0; i < TEX * TEX; i++) { out[o + i * 4] = 255; out[o + i * 4 + 1] = 128; out[o + i * 4 + 2] = 128; out[o + i * 4 + 3] = 255; } return; }
  const h = new Float32Array(TEX * TEX);
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) h[y * TEX + x] = look.draw(x / TEX, y / TEX);
  const at = (x: number, y: number) => h[((y + TEX) % TEX) * TEX + ((x + TEX) % TEX)]!;
  const k = look.bump * 3;
  for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * k, ny = (at(x, y - 1) - at(x, y + 1)) * k, l = Math.hypot(nx, ny, 1);
    const i = o + (y * TEX + x) * 4;
    out[i] = clamp(h[y * TEX + x]!) * 255; out[i + 1] = (nx / l * 0.5 + 0.5) * 255; out[i + 2] = (ny / l * 0.5 + 0.5) * 255; out[i + 3] = 255;
  }
}

/** All materials in one texture array, so parts of different materials share a draw call. Layers are painted when first used. */
export class MaterialAtlas {
  readonly texture: THREE.DataArrayTexture;
  private data = new Uint8Array(TEX * TEX * 4 * LAYERS).fill(200);
  private ready = new Set<number>();
  /** x: roughness, y: metalness, z: repeats per stud, w: kind (1 neon, 2 glass, 3 force field) */
  readonly params: THREE.Vector4[];
  constructor(anisotropy: number) {
    this.texture = new THREE.DataArrayTexture(this.data, TEX, TEX, LAYERS);
    Object.assign(this.texture, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy });
    this.params = ORDER.map((m) => { const l = LOOKS[m]!; return new THREE.Vector4(l.rough, l.metal, 1 / l.tile, m === 288 ? 1 : m === 1568 ? 2 : m === 1584 ? 3 : 0); });
  }
  use(layer: number) {
    if (this.ready.has(layer)) return;
    this.ready.add(layer);
    paint(this.data, layer);
    this.texture.needsUpdate = true;
  }
  /** A small picture of one material, for the material picker. */
  static swatch(material: number, rgb: [number, number, number], size = 48): string {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!, img = g.createImageData(size, size), look = LOOKS[material];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = look?.draw ? look.draw((x / size) * 0.6, (y / size) * 0.6) : 1, i = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) img.data[i + k] = rgb[k]! * Math.min(1, v * 1.05);
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL();
  }
}
