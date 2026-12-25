import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { memoryStore, type OutLine, PlaySession } from '@/preview/session';
import type { SceneDoc } from '@/scene/doc';

export const wasm = new Uint8Array(readFileSync(fileURLToPath(new URL('../../src/luau-wasm/luau-vm.wasm', import.meta.url))));
/** Runs a place for some seconds without a screen. */
export async function play(doc: SceneDoc, seconds: number, runOnly = false) {
  const lines: OutLine[] = [];
  const s = await PlaySession.start(doc, { out: (l) => lines.push(l), store: memoryStore() }, { wasm, seed: 1, runOnly });
  s.run(seconds);
  return { s, lines, text: (side?: string) => lines.filter((l) => l.level !== 'info' && (!side || l.side === side)).map((l) => l.text) };
}
