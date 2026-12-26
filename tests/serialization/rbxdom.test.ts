// Every file StudioR writes is read back by rbx-dom, an independent library, and compared with what rbx-dom
// sees in Studio's own file. Needs the checker: cargo build --manifest-path tests/rbx-dom-check/Cargo.toml
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportPlace } from '@/scene/serialization';
import { classExists, propInfo } from '@/scene/reflection';
import { bytes, fixture, fixtureFolders, load } from '../helpers';

const CHECKER = process.env['RBX_DOM_CHECK'] ?? 'tests/rbx-dom-check/target/debug/rbx-dom-check';
interface Seen { file: string; ok: boolean; error?: string; instances?: { at: string; class: string; name: string; props: Record<string, string> }[] }
const check = (files: string[]): Seen[] =>
  execFileSync(CHECKER, files, { maxBuffer: 1 << 30 }).toString().trim().split('\n').map((l) => JSON.parse(l) as Seen);

describe.skipIf(!existsSync(CHECKER))('rbx-dom reads what StudioR writes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'studior-'));
  for (const folder of fixtureFolders()) {
    it(folder, () => {
      for (const kind of ['xml', 'binary'] as const) {
        const src = fixture(folder, kind);
        if (!src) continue;
        const { doc } = load(bytes(src));
        const outs: string[] = [];
        for (const f of ['rbxlx', 'rbxl'] as const) {
          if (f === 'rbxlx' && folder.includes('expanded-terrain-published')) continue;
          const p = join(dir, `${folder.replace('/', '-')}-${kind}.${f}`);
          writeFileSync(p, exportPlace(doc, f).bytes);
          outs.push(p);
        }
        const [studio, ...ours] = check([src, ...outs]);
        for (const o of ours) {
          expect(o.error ?? '', o.file).toBe('');
          expect(o.ok).toBe(true);
          if (!studio!.ok) continue; // rbx-dom itself cannot read Studio's file; ours was still accepted
          expect(o.instances!.map((i) => `${i.at} ${i.class} ${i.name}`)).toEqual(studio!.instances!.map((i) => `${i.at} ${i.class} ${i.name}`));
          for (const [n, inst] of studio!.instances!.entries()) {
            for (const [k, v] of Object.entries(inst.props)) {
              // Properties retired from the API carry no type in binary files; the round-trip test covers their bytes.
              if (!classExists(inst.class) || (k !== 'Tags' && k !== 'Attributes' && !propInfo(inst.class, k)?.serializes)) continue;
              const got = o.instances![n]!.props[k] ?? EMPTY[k];
              expect(got && norm(got), `${o.file} ${inst.class}.${k}`).toBe(norm(v));
            }
          }
        }
      }
    });
  }
});

/** StudioR leaves empty tags and attributes out of the file; Studio writes them as empty. */
const EMPTY: Record<string, string> = { Tags: 'Tags(Tags { members: [] })', Attributes: 'Attributes(Attributes { data: {} })' };
const norm = (s: string) => s.replace(/-0\.0/g, '0.0');
