import { SceneDoc } from '@/scene/doc';
import { type CFrameArray, pv, type Vec3 } from '@/scene/values/types';

export function world() {
  const doc = new SceneDoc();
  const s: Record<string, string> = {};
  for (const c of ['Workspace', 'Players', 'Lighting', 'ReplicatedStorage', 'ServerScriptService', 'ServerStorage', 'StarterGui', 'StarterPack', 'StarterPlayer']) s[c] = doc.create(c, 'root');
  s.sps = doc.create('StarterPlayerScripts', s.StarterPlayer!);
  part(doc, s.Workspace!, 'Baseplate', [0, -8, 0], [512, 16, 512]);
  doc.create('SpawnLocation', s.Workspace!, { props: { Size: pv('Vector3', [12, 1, 12]), CFrame: cf([0, 0.5, 0]), Anchored: pv('bool', true) } });
  return { doc, s };
}
export const cf = (p: Vec3) => pv('CFrame', [...p, 1, 0, 0, 0, 1, 0, 0, 0, 1] as CFrameArray);
export function part(doc: SceneDoc, parent: string, name: string, at: Vec3, size: Vec3, anchored = true) {
  return doc.create('Part', parent, { name, props: { Size: pv('Vector3', size), CFrame: cf(at), Anchored: pv('bool', anchored) } });
}
