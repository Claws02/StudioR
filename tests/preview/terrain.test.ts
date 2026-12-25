import { expect, test } from 'vitest';
import { exportPlace, importPlace } from '@/scene/serialization';
import { prepareForRoblox, restoreTerrain } from '@/scene/serialization/prepare';
import { newPlace } from '@/scene/template';
import { VOXEL_PROP, Voxels } from '@/scene/terrain/voxels';
import { SceneDoc } from '@/scene/doc';
import { pv } from '@/scene/values/types';
import { play } from './play';

test('terrain made here is rebuilt by the exported script through Terrain:WriteVoxels, and can be edited again', async () => {
  const doc = newPlace('T', false);
  const v = new Voxels();
  v.fillBlock([0, -8, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], [160, 16, 160], 'Grass');
  v.fillBall([30, 0, -20], 24, 'Rock');
  v.fillBlock([-40, -4, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], [40, 8, 40], 'Water');
  const ws = doc.service('Workspace')!, t = doc.children(ws.id).find((c) => c.cls === 'Terrain')!;
  doc.setProp(t.id, VOXEL_PROP, pv('BinaryString', v.toBase64()));
  const { doc: out, notes } = prepareForRoblox(doc);
  expect(notes).toHaveLength(1);
  const file = exportPlace(out, 'rbxl');
  const back = new SceneDoc();
  importPlace(back, file.bytes, 'T');
  // The script itself builds the terrain: nothing else in this file holds it.
  const { s, text } = await play(back, 0.2, true);
  expect(text().filter((l) => l.includes('rror'))).toEqual([]);
  expect(s.voxels.cells).toBe(v.cells);
  for (const p of [[7, 3, -5], [0, -2, 0], [-10, -1, 2], [3, 5, 3]] as [number, number, number][]) { const [m, o] = s.voxels.get(...p), [m2, o2] = v.get(...p); expect(m).toBe(m2); expect(Math.abs(o - o2)).toBeLessThanOrEqual(1); }
  expect(restoreTerrain(back)).toBe(true);
  expect(Voxels.fromProps(back.children(back.service('Workspace')!.id).find((c) => c.cls === 'Terrain')!.props).cells).toBe(v.cells);
  expect(back.service('ServerScriptService')!.children).toHaveLength(0);
});
test('players stand on terrain, and ReadVoxels sees it', async () => {
  const doc = newPlace('T', false);
  const sss = doc.service('ServerScriptService')!.id;
  doc.create('Script', sss, { props: { Source: pv('ProtectedString', `workspace.Terrain:FillBlock(CFrame.new(0, 80, 0), Vector3.new(80, 16, 80), Enum.Material.Sand)
local m, o = workspace.Terrain:ReadVoxels(Region3.new(Vector3.new(0, 76, 0), Vector3.new(4, 80, 4)), 4)
print(m[1][1][1], o[1][1][1])`) } });
  const { s, text } = await play(doc, 3);
  expect(text()).toContain('Enum.Material.Sand 1');
  expect(s.character()!.grounded).toBe(true);
  expect(s.character()!.body.translation().y).toBeCloseTo(91, 0);
});
