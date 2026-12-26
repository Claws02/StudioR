import type { ToolContext } from '@/ai/tools';
import type { SceneDoc } from '@/scene/doc';
import { exportPlace } from '@/scene/serialization';
import { prepareForRoblox } from '@/scene/serialization/prepare';
import { problems } from './analysis';
import { play } from '../preview/play';

/** The same context the app gives its agents, with answers to permission questions scripted. */
export function context(doc: SceneDoc, yes: boolean | ((title: string) => boolean) = true) {
  const asked: string[] = [], saved: string[] = [];
  const ctx: ToolContext = {
    doc, source: 'Test', made: new Set(),
    approve: async (r) => { asked.push(r.title); return typeof yes === 'function' ? yes(r.title) : yes; },
    validate: async () => (await problems(doc)).map((p) => { const m = /^(\w+) (.+?):(\d+) (.*)$/s.exec(p)!; return { severity: m[1] === 'error' ? 'error' : 'warning', path: m[2]!, line: Number(m[3]), message: m[4]! }; }),
    playTest: async (seconds) => { const { s, lines } = await play(doc, seconds), of = (l: string) => lines.filter((x) => x.level === l).map((x) => `${x.script}: ${x.text}`); return { seconds, errors: of('error'), warnings: of('warn'), printed: of('print'), grounded: s.character()?.grounded ?? false }; },
    exportPlace: (f) => { const p = prepareForRoblox(doc), r = exportPlace(p.doc, f); return { name: `${doc.meta.name}.${f}`, bytes: r.bytes.length, notes: [...p.notes, ...r.losses] }; },
    checkpoint: async (l) => { saved.push(l); },
  };
  return { ctx, asked, saved };
}
