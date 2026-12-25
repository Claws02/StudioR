import { expect, test } from 'vitest';
import { meshVoxels } from '@/scene/terrain/mesh';
import { decodeSmoothGrid, Voxels } from '@/scene/terrain/voxels';

test('a filled block meshes to its own faces, wound outward, across chunk borders', () => {
  const v = new Voxels();
  v.fillBlock([0, 8, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], [64, 16, 64], 'Grass');
  const meshes = meshVoxels(v, { water: false });
  expect(meshes.length).toBeGreaterThanOrEqual(4);
  let top = -Infinity, bottom = Infinity, area = 0, volume = 0;
  for (const m of meshes) {
    const p = (i: number) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
    for (let i = 1; i < m.positions.length; i += 3) { top = Math.max(top, m.positions[i]!); bottom = Math.min(bottom, m.positions[i]!); }
    for (let t = 0; t < m.indices.length; t += 3) {
      const [a, b, c] = [p(m.indices[t]!), p(m.indices[t + 1]!), p(m.indices[t + 2]!)] as [number[], number[], number[]];
      const u = b.map((x, i) => x - a[i]!), w = c.map((x, i) => x - a[i]!);
      const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      area += Math.hypot(...n) / 2;
      volume += (a[0]! * n[0]! + a[1]! * n[1]! + a[2]! * n[2]!) / 6;
    }
  }
  expect(top).toBeCloseTo(16, 1);
  expect(bottom).toBeCloseTo(0, 1);
  expect(volume).toBeGreaterThan(64 * 64 * 16 * 0.9); // positive only when triangles face outward and the shell is closed
  expect(volume).toBeLessThan(64 * 64 * 16 * 1.02);
  expect(area).toBeGreaterThan(0);
});
test('terrain survives saving', () => {
  const v = new Voxels();
  v.fillBall([10, 0, -200], 30, 'Rock');
  v.fillCylinder([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 8, 40, 'Sand');
  v.fillBall([0, 0, 0], 10, 'Air');
  const w = Voxels.decode(v.encode());
  expect(w.cells).toBe(v.cells);
  expect(w.get(2, -1, -50)).toEqual(v.get(2, -1, -50));
  expect(v.heightAt(10, -200)).toBeGreaterThan(24);
});
test('unknown terrain bytes are refused rather than shown wrong', () => {
  expect(decodeSmoothGrid(new Uint8Array([1, 5]))?.empty).toBe(true);
  expect(decodeSmoothGrid(new Uint8Array([3, 4, 4]))).toBeNull();
  expect(decodeSmoothGrid(new Uint8Array([1, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 130, 255]))).toBeNull();
});
