import { PROP_KINDS, PROPS, humanoid15, type PropKind, random } from '@/ai/kits/build';
import { building, npc, type ToolContext } from '@/ai/tools';
import { editor } from '@/editor/editor';
import type { Vec3 } from '@/scene/values/types';
import { pv } from '@/scene/values/types';
import * as M from '@/shared/cframe';

const NAMES: Partial<Record<PropKind, string>> = { hut: 'Cabin', tower: 'Lookout', ruin: 'Ruins', chest: 'Chest', coin: 'Coin' };
const title = (k: PropKind) => NAMES[k] ?? k[0]!.toUpperCase() + k.slice(1);
/** Models that come with StudioR. They are ordinary parts, so everything about them can be changed. */
export function Ready({ done }: { done?: (() => void) | undefined }) {
  const put = (label: string, make: (at: Vec3) => string) => {
    const p = editor.lookPoint(), at: Vec3 = [Math.round(p[0]), p[1], Math.round(p[2])];
    editor.attempt(() => editor.doc.transact(`Add ${label}`, () => { const id = make(at); editor.selection = [id]; }));
    editor.focusView(editor.selection, 24);
    done?.();
  };
  const { doc } = editor, ws = () => editor.targetParent(), c = () => ({ doc: editor.doc }) as ToolContext;
  const b = (label: string, make: (at: Vec3) => string) => <button key={label} type="button" className="btn btn-line !justify-start text-[13px]" onClick={() => put(label, make)}>{label}</button>;
  return <>
    <h3 className="label pt-3 pb-1.5 font-semibold">Characters</h3>
    <div className="grid grid-cols-2 gap-1.5">
      {b('Villager who talks', (at) => npc(c(), { name: 'Villager', position: at, lines: ['Hello, traveller!', 'The bridge is that way.'], mode: 'Stand' }))}
      {b('Wanderer', (at) => npc(c(), { name: 'Wanderer', position: at, mode: 'Wander', shirt: [96, 140, 90] }))}
      {b('Guard on patrol', (at) => npc(c(), { name: 'Guard', position: at, mode: 'Patrol', shirt: [150, 60, 60], legs: [40, 42, 50] }))}
      {b('Player-shaped body', (at) => { const id = humanoid15(doc, ws(), 'Character', M.at([at[0], at[1] + 3, at[2]]), { skin: [245, 205, 48], shirt: [52, 120, 200], legs: [60, 70, 90] }); doc.setProp(doc.childNamed(id, 'HumanoidRootPart')!.id, 'Anchored', pv('bool', true)); return id; })}
    </div>
    <h3 className="label pt-3 pb-1.5 font-semibold">Ready-made models</h3>
    <div className="grid grid-cols-2 gap-1.5">
      {b('House', (at) => building(c(), { name: 'House', size: [28, 12, 22], position: at, roof: 'gable' }))}
      {b('Two-floor building', (at) => building(c(), { name: 'Building', size: [36, 12, 30], position: at, floors: 2 }))}
      {PROP_KINDS.map((k) => b(title(k), (at) => PROPS[k](doc, ws(), M.at(at), random(Math.floor(Math.random() * 1e9)), {})))}
    </div>
  </>;
}
