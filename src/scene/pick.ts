import { inverse, apply, rotate, halfExtents, mul } from '@/shared/cframe';
import { isA } from './reflection';
import type { Tree } from './tree';
import type { CFrameArray as CF, Vec3 } from './values/types';

export interface Hit { id: string; t: number; point: Vec3; normal: Vec3 }

/** Where a ray enters a part, using its real shape for balls, cylinders and wedges. */
export function rayPart(cls: string, shape: number, c: CF, size: Vec3, o: Vec3, d: Vec3): { t: number; n: Vec3 } | null {
  const inv = inverse(c), lo = apply(inv, o), ld = rotate(inv, d);
  if (cls === 'Part' && shape === 0) {
    const r = Math.min(...size) / 2, b = lo[0] * ld[0] + lo[1] * ld[1] + lo[2] * ld[2], a = ld[0] ** 2 + ld[1] ** 2 + ld[2] ** 2, k = lo[0] ** 2 + lo[1] ** 2 + lo[2] ** 2 - r * r, q = b * b - a * k;
    if (q < 0) return null;
    const t = (-b - Math.sqrt(q)) / a;
    if (t < 0) return null;
    return { t, n: rotate(c, [(lo[0] + ld[0] * t) / r, (lo[1] + ld[1] * t) / r, (lo[2] + ld[2] * t) / r]) };
  }
  let t0 = 0, t1 = Infinity, n: Vec3 = [0, 1, 0], hit = false;
  const cut = (normal: Vec3, dist: number) => {
    const s = normal[0] * lo[0] + normal[1] * lo[1] + normal[2] * lo[2] - dist, v = normal[0] * ld[0] + normal[1] * ld[1] + normal[2] * ld[2];
    if (Math.abs(v) < 1e-12) return s <= 0;
    const t = -s / v;
    if (v < 0) { if (t > t0) { t0 = t; n = normal; hit = true; } } else if (t < t1) t1 = t;
    return t0 <= t1;
  };
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const m: Vec3 = [0, 0, 0]; m[i] = s; if (!cut(m, size[i]! / 2)) return null; }
  if (cls === 'WedgePart' || (cls === 'Part' && shape === 3)) { const l = Math.hypot(size[1], size[2]); if (!cut([0, size[2] / l, -size[1] / l], 0)) return null; }
  return hit ? { t: t0, n: rotate(c, n) } : null;
}

export function pick(tree: Tree, o: Vec3, d: Vec3, ok: (id: string) => boolean = () => true): Hit | null {
  let best: Hit | null = null;
  const ws = tree.service('Workspace');
  if (!ws) return null;
  for (const n of tree.walk(ws.id)) {
    if (n.cls === 'Terrain' || !isA(n.cls, 'BasePart') || !ok(n.id)) continue;
    const c = tree.prop(n.id, 'CFrame')?.v as CF | undefined, size = tree.prop(n.id, 'Size')?.v as Vec3 | undefined;
    if (!c || !size) continue;
    // A quick sphere test first, so big worlds stay fast.
    const r = Math.hypot(...size) / 2, x = c[0] - o[0], y = c[1] - o[1], z = c[2] - o[2], along = x * d[0] + y * d[1] + z * d[2];
    if (x * x + y * y + z * z - along * along > r * r || along < -r) continue;
    const h = rayPart(n.cls, (tree.prop(n.id, 'Shape')?.v as number) ?? 1, c, size, o, d);
    if (h && (!best || h.t < best.t)) best = { id: n.id, t: h.t, point: [o[0] + d[0] * h.t, o[1] + d[1] * h.t, o[2] + d[2] * h.t], normal: h.n };
  }
  return best;
}

/** Every part under the given instances, themselves included. */
export function partsUnder(tree: Tree, ids: Iterable<string>): string[] {
  const out = new Set<string>();
  for (const id of ids) for (const n of tree.walk(id)) if (isA(n.cls, 'BasePart') && n.cls !== 'Terrain') out.add(n.id);
  return [...out];
}
export interface Bounds { lo: Vec3; hi: Vec3 }
export function boundsOf(tree: Tree, parts: Iterable<string>, frame?: CF): Bounds | null {
  let b: Bounds | null = null;
  const inv = frame ? inverse(frame) : null;
  for (const id of parts) {
    let c = tree.prop(id, 'CFrame')?.v as CF | undefined;
    const size = tree.prop(id, 'Size')?.v as Vec3 | undefined;
    if (!c || !size) continue;
    if (inv) c = mul(inv, c);
    const h = halfExtents(c, size);
    const lo: Vec3 = [c[0] - h[0], c[1] - h[1], c[2] - h[2]], hi: Vec3 = [c[0] + h[0], c[1] + h[1], c[2] + h[2]];
    if (!b) b = { lo, hi }; else for (let i = 0; i < 3; i++) { b.lo[i] = Math.min(b.lo[i]!, lo[i]!); b.hi[i] = Math.max(b.hi[i]!, hi[i]!); }
  }
  return b;
}
export const centre = (b: Bounds): Vec3 => [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2];
