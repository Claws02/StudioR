import type { Vec3 } from '@/scene/values/types';
import type { Physics } from './physics';

const CELL = 2, MAX_NODES = 6000;

/**
 * A* over a 2-stud grid, reading the ground with downward rays. Roblox uses a navigation mesh, so waypoints differ,
 * but the result is the same kind: walkable points with jumps marked.
 */
export function findPath(ph: Physics, a: Vec3, b: Vec3, agent: { radius: number; height: number; jump: boolean }): [number, number, number, boolean][] {
  const skip = { exclude: true, solid: true, ids: [...ph.characters.values()].map((c) => c.model) };
  const ground = (x: number, z: number, y: number): number | null => {
    const h = ph.ray([x, y + 7.5, z], [0, -20, 0], skip);
    if (!h) return null;
    const head = ph.ray([x, h.p[1] + 0.3, z], [0, agent.height, 0], skip);
    return head ? null : h.p[1];
  };
  const goalY = ground(b[0], b[2], b[1]) ?? b[1], startY = ground(a[0], a[2], a[1]) ?? a[1];
  const key = (i: number, j: number) => i * 100003 + j;
  interface N { i: number; j: number; y: number; g: number; f: number; from: N | null; jump: boolean }
  const gi = Math.round((b[0] - a[0]) / CELL), gj = Math.round((b[2] - a[2]) / CELL);
  const h = (i: number, j: number) => Math.hypot(i - gi, j - gj);
  const open: N[] = [{ i: 0, j: 0, y: startY, g: 0, f: h(0, 0), from: null, jump: false }];
  const best = new Map<number, number>([[key(0, 0), 0]]);
  const r = agent.radius * 0.9;
  for (let n = 0; open.length && n < MAX_NODES; n++) {
    let k = 0;
    for (let x = 1; x < open.length; x++) if (open[x]!.f < open[k]!.f) k = x;
    const c = open[k]!;
    open[k] = open[open.length - 1]!;
    open.pop();
    if (c.i === gi && c.j === gj && Math.abs(c.y - goalY) < 6) {
      const pts: N[] = [];
      for (let p: N | null = c; p; p = p.from) pts.unshift(p);
      const out = pts.map((p): [number, number, number, boolean] => [a[0] + p.i * CELL, p.y, a[2] + p.j * CELL, p.jump]);
      out[out.length - 1] = [b[0], goalY, b[2], false];
      return thin(out);
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const i = c.i + di, j = c.j + dj;
      const x = a[0] + i * CELL, z = a[2] + j * CELL;
      const y = ground(x, z, c.y);
      if (y === null) continue;
      const up = y - c.y;
      if (up > (agent.jump ? 7 : 2.2) || up < -16) continue;
      const from: Vec3 = [a[0] + c.i * CELL, Math.max(c.y, y) + 1.2, a[2] + c.j * CELL];
      const d: Vec3 = [di * CELL, 0, dj * CELL], l = Math.hypot(di, dj);
      const side: Vec3 = [(-dj / l) * r, 0, (di / l) * r];
      if ([0, 1, -1].some((s) => ph.ray([from[0] + side[0] * s, from[1], from[2] + side[2] * s], d, skip))) continue;
      const g = c.g + l + Math.max(0, up) * 0.6;
      const id = key(i, j);
      if (g >= (best.get(id) ?? Infinity)) continue;
      best.set(id, g);
      open.push({ i, j, y, g, f: g + h(i, j), from: c, jump: up > 2.2 });
    }
  }
  return [];
}
/** Drops points that lie on a straight, level run. */
function thin(p: [number, number, number, boolean][]) {
  return p.filter((c, i) => {
    const a = p[i - 1], b = p[i + 1];
    if (!a || !b || c[3] || b[3] || i % 4 === 0) return true;
    return Math.abs((c[0] - a[0]) * (b[2] - c[2]) - (c[2] - a[2]) * (b[0] - c[0])) > 1e-6 || Math.abs(c[1] - a[1]) > 0.3;
  });
}
