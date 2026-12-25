import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { type Node, SceneDoc } from '@/scene/doc';
import type { PropValue } from '@/scene/values/types';
import { loadPlace } from '@/scene/serialization/items';
import { readRoblox } from '@/scene/serialization';

export const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
export const bytes = (p: string) => new Uint8Array(readFileSync(p));
export const fixtureFolders = () => ['models', 'places'].flatMap((k) => readdirSync(join(FIXTURES, k)).map((n) => `${k}/${n}`));
export const fixture = (folder: string, kind: 'xml' | 'binary') => {
  const f = readdirSync(join(FIXTURES, folder)).find((x) => x.startsWith(kind + '.'));
  return f ? join(FIXTURES, folder, f) : null;
};

export function load(b: Uint8Array) {
  const doc = new SceneDoc();
  const report = loadPlace(doc, readRoblox(b), 'test');
  return { doc, report };
}

/** A document as plain data with instance ids replaced by paths of child indexes, so two loads can be compared. */
export function plain(doc: SceneDoc) {
  const pos = new Map<string, string>();
  const mark = (n: Node, p: string) => { pos.set(n.id, p); n.children.forEach((c, i) => mark(doc.need(c), `${p}/${i}`)); };
  mark(doc.root, '');
  // The JSON trip makes -0 and 0 equal: the binary format stores axis-aligned rotations as one byte, without signs of zero.
  return (JSON.parse(JSON.stringify([...doc.walk()].map((n) => ({
    at: pos.get(n.id), cls: n.cls, name: n.name, tags: n.tags, attrs: sort(n.attrs),
    props: sort(Object.fromEntries(Object.entries(n.props).map(([k, v]) => [k, v.t === 'Ref' ? { t: 'Ref', v: v.v ? pos.get(v.v) : null } : v]))),
  })))) as { at: string; cls: string; name: string; tags: string[]; attrs: Record<string, PropValue>; props: Record<string, PropValue> }[]);
}
const sort = <T>(o: Readonly<Record<string, T>>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
