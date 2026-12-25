import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SceneDoc } from '@/scene/doc';
import { Analysis } from '@/scripting/engine';
import { childNames, moduleName, scriptsOf, sourceOf } from '@/scripting/project';

const at = (p: string) => fileURLToPath(new URL('../../' + p, import.meta.url));
let ready: Promise<Analysis> | null = null;
export const analysis = () => (ready ??= Analysis.load(readFileSync(at('public/luau/roblox.d.luau'), 'utf8'), new Uint8Array(readFileSync(at('src/luau-wasm/luau-analysis.wasm')))));
/** Type-checks every script in a project the way the editor does. */
export async function problems(doc: SceneDoc): Promise<string[]> {
  const a = await analysis();
  a.clear();
  for (const s of scriptsOf(doc)) a.set(moduleName(doc, s.id), sourceOf(doc, s.id));
  a.children(childNames(doc));
  return scriptsOf(doc).flatMap((s) => a.check(moduleName(doc, s.id)).map((d) => `${d.severity} ${doc.path(s.id)}:${d.l0 + 1} ${d.message}`));
}
