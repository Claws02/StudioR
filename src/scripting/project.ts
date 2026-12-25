import type { SceneDoc } from '@/scene/doc';
import { isA } from '@/scene/reflection';

/** A script's name for the checker: game/ReplicatedStorage/Coins. Requires resolve through it. */
export const moduleName = (doc: SceneDoc, id: string) => {
  const parts: string[] = [];
  for (let n = doc.get(id); n?.parent; n = doc.get(n.parent)) parts.unshift(n.name);
  return 'game/' + parts.join('/');
};
export const isScript = (cls: string) => isA(cls, 'LuaSourceContainer');
export const sourceOf = (doc: SceneDoc, id: string) => { const s = doc.get(id)?.props.Source?.v; return typeof s === 'string' ? s : ''; };
export const scriptsOf = (doc: SceneDoc) => [...doc.walk()].filter((n) => isScript(n.cls));

/** Instance names scripts can index. A name used by two different classes stays untyped. */
export function childNames(doc: SceneDoc): [string, string][] {
  const m = new Map<string, string>();
  for (const n of doc.walk()) { if (!/^[A-Za-z_]\w*$/.test(n.name)) continue; const had = m.get(n.name); m.set(n.name, had && had !== n.cls ? 'Instance' : n.cls); }
  return [...m];
}
export const runsOn = (cls: string): 'server' | 'client' | 'shared' => (cls === 'LocalScript' ? 'client' : cls === 'ModuleScript' ? 'shared' : 'server');
