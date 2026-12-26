import { SceneDoc } from '../doc';
import { pv } from '../values/types';
import { TERRAIN_MATERIALS, VOXEL_PROP, Voxels } from '../terrain/voxels';
import { fromBase64 } from '@/shared/bytes';

/** Marks the script that rebuilds terrain, so opening the file in StudioR again gives back editable terrain. */
export const TERRAIN_SCRIPT = 'StudioRTerrain';
const PART = 120_000;

/**
 * Roblox's saved terrain format is not documented, so StudioR does not guess at it. Terrain made here is exported as
 * data plus this script, which writes it with the documented Terrain:WriteVoxels when the game starts.
 */
export const TERRAIN_SOURCE = `-- Made by StudioR. Builds this game's terrain when the server starts, using Terrain:WriteVoxels.
-- Delete this script if you replace the terrain in Roblox Studio.
local terrain = workspace.Terrain
local MATERIALS = { ${TERRAIN_MATERIALS.map((m) => `Enum.Material.${m}`).join(', ')} }
local parts = {}
for i = 1, script:GetAttribute("Parts") do
	parts[i] = require(script:FindFirstChild("Data" .. i))
end
local text = table.concat(parts)
local ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local value = {}
for i = 1, 64 do
	value[string.byte(ALPHABET, i)] = i - 1
end
local size = (#text // 4) * 3
local bytes = buffer.create(size)
for i = 0, #text // 4 - 1 do
	local a, b, c, d = string.byte(text, i * 4 + 1, i * 4 + 4)
	local n = value[a] * 262144 + value[b] * 4096 + (value[c] or 0) * 64 + (value[d] or 0)
	buffer.writeu8(bytes, i * 3, n // 65536)
	buffer.writeu8(bytes, i * 3 + 1, (n // 256) % 256)
	buffer.writeu8(bytes, i * 3 + 2, n % 256)
end
local N, STUDS = 32, 4
local at = 8
for _ = 1, buffer.readu32(bytes, 4) do
	local cx, cy, cz = buffer.readi16(bytes, at), buffer.readi16(bytes, at + 2), buffer.readi16(bytes, at + 4)
	at += 6
	local materials, occupancy = table.create(N), table.create(N)
	for x = 1, N do
		materials[x], occupancy[x] = table.create(N), table.create(N)
		for y = 1, N do
			materials[x][y], occupancy[x][y] = table.create(N), table.create(N)
		end
	end
	local i = 0
	while i < N * N * N do
		local material, fill, count = MATERIALS[buffer.readu8(bytes, at) + 1], buffer.readu8(bytes, at + 1) / 255, buffer.readu8(bytes, at + 2) + 1
		at += 3
		for k = i, i + count - 1 do
			local x, z, y = k % N + 1, (k // N) % N + 1, k // (N * N) + 1
			materials[x][y][z], occupancy[x][y][z] = material, fill
		end
		i += count
	end
	local low = Vector3.new(cx, cy, cz) * N * STUDS
	terrain:WriteVoxels(Region3.new(low, low + Vector3.one * N * STUDS), STUDS, materials, occupancy)
end
`;

export interface Prepared { doc: SceneDoc; notes: string[] }
/** A copy of the project with everything Roblox would not understand turned into something it does. */
export function prepareForRoblox(source: SceneDoc): Prepared {
  const doc = new SceneDoc();
  doc.load(source.toJSON());
  const notes: string[] = [];
  for (const n of [...doc.walk()]) {
    const v = n.props[VOXEL_PROP];
    if (v?.t === 'BinaryString') {
      doc.setProp(n.id, VOXEL_PROP, null);
      const home = doc.service('ServerScriptService')?.id ?? doc.create('ServerScriptService', 'root');
      const old = doc.childNamed(home, TERRAIN_SCRIPT);
      if (old) doc.remove(old.id);
      const count = Math.ceil(v.v.length / PART);
      const s = doc.create('Script', home, { name: TERRAIN_SCRIPT, props: { Source: pv('ProtectedString', TERRAIN_SOURCE) }, attrs: { Parts: pv('double', count) } });
      for (let i = 0; i < count; i++) doc.create('ModuleScript', s, { name: `Data${i + 1}`, props: { Source: pv('ProtectedString', `return "${v.v.slice(i * PART, (i + 1) * PART)}"\n`) } });
      notes.push(`Terrain is rebuilt by the script ServerScriptService.${TERRAIN_SCRIPT} when the game starts.`);
    }
    for (const [k, p] of Object.entries(n.props)) {
      const uri = p.t === 'ContentId' || p.t === 'string' ? p.v : p.t === 'Content' && p.v && 'uri' in p.v ? p.v.uri : '';
      if (uri.startsWith('studior://')) { doc.setProp(n.id, k, null); notes.push(`${doc.path(n.id)} uses a picture that has not been uploaded to Roblox yet, so it is left blank.`); }
    }
  }
  return { doc, notes };
}
/** The other direction: finds the terrain script in an opened file and turns it back into terrain that can be edited. */
export function restoreTerrain(doc: SceneDoc): boolean {
  const home = doc.service('ServerScriptService'), s = home && doc.childNamed(home.id, TERRAIN_SCRIPT), ws = doc.service('Workspace');
  const terrain = ws && doc.children(ws.id).find((c) => c.cls === 'Terrain');
  if (!s || !terrain) return false;
  const text = [...doc.children(s.id)].filter((c) => /^Data\d+$/.test(c.name)).sort((a, b) => Number(a.name.slice(4)) - Number(b.name.slice(4))).map((c) => /^return "([A-Za-z0-9+/=]*)"/.exec((c.props.Source?.v as string | undefined) ?? '')?.[1] ?? '').join('');
  try { Voxels.decode(fromBase64(text)); } catch { return false; }
  doc.setProp(terrain.id, VOXEL_PROP, pv('BinaryString', text));
  doc.remove(s.id);
  return true;
}
