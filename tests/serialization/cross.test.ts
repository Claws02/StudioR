// The same place saved twice by Studio, once as XML and once as binary, must mean the same thing to StudioR.
import { describe, expect, it } from 'vitest';
import { propInfo } from '@/scene/reflection';
import { bytes, fixture, fixtureFolders, load, plain } from '../helpers';

type P = ReturnType<typeof plain>;
function names0(p: P, at: string): string {
  const by = new Map(p.map((n) => [n.at, n]));
  const parts: string[] = [];
  for (let a = at; a; a = a.slice(0, a.lastIndexOf('/'))) parts.unshift(`${by.get(a)!.cls}:${by.get(a)!.name}`);
  return parts.join('/');
}

/** Older Studio versions wrote floats to XML with 6 digits, so numbers may differ in the last places. */
function close(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 2e-5 * Math.max(1, Math.abs(a));
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => close(x, b[i]));
  return JSON.stringify(a) === JSON.stringify(b);
}
/** These two files were saved from two different parts, so their positions differ. */
const TWO_PARTS = 'models/default-inserted-part';

describe('XML and binary copies of one place agree', () => {
  for (const folder of fixtureFolders()) {
    const x = fixture(folder, 'xml'), b = fixture(folder, 'binary');
    if (!x || !b) continue;
    it(folder, () => {
      const px = plain(load(bytes(x)).doc), pb = plain(load(bytes(b)).doc);
      // Studio does not save the same helper services in both formats, nor in the same order, so instances
      // are matched by their path of names instead of by position.
      const keyed = (p: typeof px) => {
        const names = new Map(p.map((n) => [n.at, n.at ? `${names0(p, n.at)}` : '']));
        const count = new Map<string, number>();
        return new Map(p.map((n) => { const k = names.get(n.at)!; const c = count.get(k) ?? 0; count.set(k, c + 1); return [`${k}#${c}`, n]; }));
      };
      const at = keyed(pb), xs = keyed(px);
      const shared = [...xs.keys()].filter((k) => at.has(k));
      expect(shared.length / xs.size).toBeGreaterThan(folder.startsWith('models/') ? 0.999 : 0.9);
      const differ: string[] = [];
      let same = 0;
      for (const key of shared) {
        const n = xs.get(key)!, m = at.get(key)!;
        expect(m.cls).toBe(n.cls);
        for (const [k, v] of Object.entries(n.props)) {
          const w = m.props[k];
          // Unknown properties carry no type to compare; ids and the camera are made fresh on every save.
          if (!w || !propInfo(n.cls, k) || v.t === 'Ref' || k === 'UniqueId' || k === 'HistoryId' || k === 'ScriptGuid' || n.cls === 'Camera' || (folder === TWO_PARTS && k === 'CFrame')) continue;
          if (close(v.v, w.v)) same++;
          else differ.push(`${n.cls}.${k}: xml ${JSON.stringify(v).slice(0, 90)} binary ${JSON.stringify(w).slice(0, 90)}`);
        }
      }
      expect(differ).toEqual([]);
      if (px.some((n) => Object.keys(n.props).length > 3)) expect(same).toBeGreaterThan(0);
    });
  }
});
