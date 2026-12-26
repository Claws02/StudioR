// Runs against files saved by Roblox Studio itself (rojo-rbx/rbx-test-files, MIT).
import { describe, expect, it } from 'vitest';
import { exportPlace, readRoblox } from '@/scene/serialization';
import { propInfo } from '@/scene/reflection';
import { coerce } from '@/scene/serialization/items';
import { bytes, FIXTURES, fixture, fixtureFolders, load, plain } from '../helpers';

const folders = fixtureFolders();

describe('files saved by Roblox Studio', () => {
  it('has fixtures to test', () => expect(folders.length).toBeGreaterThan(20));

  for (const folder of folders) {
    describe(folder, () => {
      for (const kind of ['xml', 'binary'] as const) {
        const path = fixture(folder, kind);
        if (!path) continue;
        it(`reads the ${kind} file without losing anything`, () => {
          const { report } = load(bytes(path));
          expect(report.losses).toEqual([]);
          expect(report.notes.filter((n) => n.includes('NOT kept'))).toEqual([]);
          expect(report.instances).toBeGreaterThan(0);
        });
        for (const out of ['rbxlx', 'rbxl'] as const) {
          it(`survives ${kind} -> StudioR -> ${out} -> StudioR unchanged`, () => {
            const a = load(bytes(path)).doc;
            if (out === 'rbxlx' && folder.includes('expanded-terrain-published')) {
              // The XML format has no place for a terrain bundle id. StudioR refuses rather than writing an empty terrain.
              expect(() => exportPlace(a, out)).toThrow(/export as \.rbxl/i);
              return;
            }
            const file = exportPlace(a, out);
            expect(file.losses).toEqual([]);
            const b = load(file.bytes).doc;
            const pa = plain(a), pb = plain(b);
            if (out === 'rbxlx') expect(pb).toEqual(pa);
            // The binary format makes every instance of a class carry the same properties, so extra defaults may appear.
            else for (const [i, x] of pa.entries()) {
              expect({ ...pb[i], props: undefined }).toEqual({ ...x, props: undefined });
              for (const [k, v] of Object.entries(x.props)) {
                const got = pb[i]!.props[k]!;
                // Binary files do not say whether text is a string or raw bytes. For a property that no longer
                // exists in the API there is nothing to ask, so the bytes are compared instead of the label.
                expect(propInfo(x.cls, k) ? got : (coerce(got, v.t) ?? got), `${x.cls}.${k}`).toEqual(v);
              }
            }
          });
        }
      }
    });
  }

  it('reads the new .rbx archive Studio 0.751 saves, with the same content as its .rbxl', () => {
    const folder = `${FIXTURES}/places/baseplate-751`;
    const a = load(bytes(`${folder}/archive.rbx`)), b = load(bytes(`${folder}/binary.rbxl`));
    expect(a.report.notes).toEqual([]);
    expect(plain(a.doc)).toEqual(plain(b.doc));
  });

  it('rejects the wrong kind of file with a clear message', () => {
    expect(() => readRoblox(new TextEncoder().encode('hello'))).toThrow(/neither/);
    expect(() => readRoblox(bytes(fixture('places/baseplate-751', 'binary')!).slice(0, 4000))).toThrow(/ends early/);
  });
});
