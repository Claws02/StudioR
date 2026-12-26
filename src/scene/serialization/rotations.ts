import type { CFrameArray } from '../values/types';

// The 24 axis-aligned rotations the binary format stores as one byte. Angles are degrees, applied Y, then X, then Z.
const ANGLES: [number, number, number, number][] = [
  [0x02, 0, 0, 0], [0x03, 90, 0, 0], [0x05, 0, 180, 180], [0x06, -90, 0, 0], [0x07, 0, 180, 90], [0x09, 0, 90, 90], [0x0a, 0, 0, 90], [0x0c, 0, -90, 90],
  [0x0d, -90, -90, 0], [0x0e, 0, -90, 0], [0x10, 90, -90, 0], [0x11, 0, 90, 180], [0x14, 0, 180, 0], [0x15, -90, -180, 0], [0x17, 0, 0, 180], [0x18, 90, 180, 0],
  [0x19, 0, 0, -90], [0x1b, 0, -90, -90], [0x1c, 0, -180, -90], [0x1e, 0, 90, -90], [0x1f, 90, 90, 0], [0x20, 0, 90, 0], [0x22, -90, 90, 0], [0x23, 0, -90, 180],
];

const trig = (deg: number): [number, number] => {
  const q = (((deg % 360) + 360) % 360) / 90;
  return [[1, 0], [0, 1], [-1, 0], [0, -1]][q] as [number, number];
};
const z = (n: number) => n + 0; // turns -0 into 0

export const ROTATIONS = new Map<number, number[]>(
  ANGLES.map(([id, x, y, zed]) => {
    const [cx, sx] = trig(x), [cy, sy] = trig(y), [cz, sz] = trig(zed);
    // R = Ry * Rx * Rz
    return [id, [
      cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx,
      cx * sz, cx * cz, -sx,
      -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx,
    ].map(z)];
  }),
);
const byKey = new Map([...ROTATIONS].map(([id, r]) => [r.join(), id]));

export const rotationId = (cf: CFrameArray): number => byKey.get(cf.slice(3).map(z).join()) ?? 0;
