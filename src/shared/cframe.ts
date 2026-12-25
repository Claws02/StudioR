import type { CFrameArray as CF, Vec3 } from '@/scene/values/types';

/** CFrame maths on Roblox's own layout: x y z, then the rotation matrix row by row. */
export const identity = (): CF => [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];
export const at = (p: Vec3): CF => [p[0], p[1], p[2], 1, 0, 0, 0, 1, 0, 0, 0, 1];
export const pos = (c: CF): Vec3 => [c[0], c[1], c[2]];
export const withPos = (c: CF, p: Vec3): CF => [p[0], p[1], p[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10], c[11]];

export function mul(a: CF, b: CF): CF {
  const r = (i: number, j: number) => a[3 + i * 3]! * b[3 + j]! + a[4 + i * 3]! * b[6 + j]! + a[5 + i * 3]! * b[9 + j]!;
  const p = (i: number) => a[3 + i * 3]! * b[0] + a[4 + i * 3]! * b[1] + a[5 + i * 3]! * b[2] + a[i]!;
  return [p(0), p(1), p(2), r(0, 0), r(0, 1), r(0, 2), r(1, 0), r(1, 1), r(1, 2), r(2, 0), r(2, 1), r(2, 2)];
}
export function inverse(c: CF): CF {
  const t: CF = [0, 0, 0, c[3], c[6], c[9], c[4], c[7], c[10], c[5], c[8], c[11]];
  const p = rotate(t, [-c[0], -c[1], -c[2]]);
  return withPos(t, p);
}
export const rotate = (c: CF, v: Vec3): Vec3 => [
  c[3] * v[0] + c[4] * v[1] + c[5] * v[2], c[6] * v[0] + c[7] * v[1] + c[8] * v[2], c[9] * v[0] + c[10] * v[1] + c[11] * v[2],
];
export const apply = (c: CF, v: Vec3): Vec3 => { const r = rotate(c, v); return [r[0] + c[0], r[1] + c[1], r[2] + c[2]]; };
export const unrotate = (c: CF, v: Vec3): Vec3 => [
  c[3] * v[0] + c[6] * v[1] + c[9] * v[2], c[4] * v[0] + c[7] * v[1] + c[10] * v[2], c[5] * v[0] + c[8] * v[1] + c[11] * v[2],
];

export interface Quat { x: number; y: number; z: number; w: number }
export function toQuat(c: CF): Quat {
  const [, , , a, b, d, e, f, g, h, i, j] = c;
  const t = a + f + j;
  let q: [number, number, number, number];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(i - g) / s, (d - h) / s, (e - b) / s, s / 4]; }
  else if (a > f && a > j) { const s = Math.sqrt(1 + a - f - j) * 2; q = [s / 4, (b + e) / s, (d + h) / s, (i - g) / s]; }
  else if (f > j) { const s = Math.sqrt(1 + f - a - j) * 2; q = [(b + e) / s, s / 4, (g + i) / s, (d - h) / s]; }
  else { const s = Math.sqrt(1 + j - a - f) * 2; q = [(d + h) / s, (g + i) / s, s / 4, (e - b) / s]; }
  const l = Math.hypot(...q) || 1;
  return { x: q[0] / l, y: q[1] / l, z: q[2] / l, w: q[3] / l };
}
export function fromQuat(p: { x: number; y: number; z: number }, q: Quat): CF {
  const { x, y, z, w } = q;
  return [
    p.x, p.y, p.z, 1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
/** Rotation about Y, radians. */
export const yaw = (p: Vec3, a: number): CF => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1], p[2], c, 0, s, 0, 1, 0, -s, 0, c]; };
export function axisAngle(axis: Vec3, a: number): CF {
  const l = Math.hypot(...axis) || 1, s = Math.sin(a / 2) / l;
  return fromQuat({ x: 0, y: 0, z: 0 }, { x: axis[0] * s, y: axis[1] * s, z: axis[2] * s, w: Math.cos(a / 2) });
}

const D = Math.PI / 180;
/** Roblox's Orientation property (degrees, applied Y then X then Z). */
export function fromOrientation(p: Vec3, o: Vec3): CF {
  return withPos(mul(mul(axisAngle([0, 1, 0], o[1] * D), axisAngle([1, 0, 0], o[0] * D)), axisAngle([0, 0, 1], o[2] * D)), p);
}
export function toOrientation(c: CF): Vec3 {
  const x = Math.asin(Math.max(-1, Math.min(1, -c[8])));
  if (Math.abs(c[8]) > 0.99999) return [x / D, Math.atan2(-c[9], c[3]) / D, 0];
  return [x / D, Math.atan2(c[5], c[11]) / D, Math.atan2(c[6], c[7]) / D];
}
/** Looks from one point to another, -Z forward as in Roblox. */
export function lookAt(from: Vec3, to: Vec3): CF {
  const norm = (v: Vec3): Vec3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const back = norm([from[0] - to[0], from[1] - to[1], from[2] - to[2]]);
  let right = cross([0, 1, 0], back);
  right = Math.hypot(...right) < 1e-6 ? [1, 0, 0] : norm(right);
  const up = cross(back, right);
  return [from[0], from[1], from[2], right[0], up[0], back[0], right[1], up[1], back[1], right[2], up[2], back[2]];
}
export const roundCF = (c: CF): CF => c.map((x) => { const r = Math.round(x * 1e6) / 1e6; return r === 0 ? 0 : r; }) as CF;
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

/** World-space half extents of a box part, for bounds. */
export function halfExtents(c: CF, size: Vec3): Vec3 {
  const h = (i: number) => (Math.abs(c[3 + i * 3]!) * size[0] + Math.abs(c[4 + i * 3]!) * size[1] + Math.abs(c[5 + i * 3]!) * size[2]) / 2;
  return [h(0), h(1), h(2)];
}
/** Between two frames: straight for the position, the short way round for the turn. */
export function lerp(a: CF, b: CF, k: number): CF {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const p = toQuat(a), q = toQuat(b);
  let d = p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w;
  const s = d < 0 ? -1 : 1;
  d *= s;
  const t = Math.acos(Math.min(1, d)), n = Math.sin(t), u = n > 1e-5 ? Math.sin((1 - k) * t) / n : 1 - k, v = (n > 1e-5 ? Math.sin(k * t) / n : k) * s;
  return fromQuat({ x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, z: a[2] + (b[2] - a[2]) * k }, { x: p.x * u + q.x * v, y: p.y * u + q.y * v, z: p.z * u + q.z * v, w: p.w * u + q.w * v });
}
