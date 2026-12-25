import { useEffect, useRef, useState } from 'react';
import { Copy, Diamond, Pause, Play, Plus, Repeat, SkipBack, Trash2, WandSparkles } from 'lucide-react';
import { humanoid, humanoid15 } from '@/ai/kits/build';
import { AnimateStage } from '@/editor/animate';
import { useClip } from '@/editor/use-clip';
import { editor, useEditorVersion } from '@/editor/editor';
import { addPreset, clipsIn, FRAME, newClip, type Preset, PRESETS, turnOf } from '@/scene/anim/clip';
import { pv } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import { Commit, IconButton } from './ui';
import { viewport } from './ViewportPane';

const EASE: [string, [number, number]][] = [['Even', [0, 0]], ['Smooth', [3, 2]], ['Speeds up', [3, 0]], ['Slows down', [3, 1]], ['Holds, then jumps', [1, 0]], ['Bounces', [4, 1]], ['Springs', [2, 1]]];

/** The animation editor's timeline. The rig itself is posed in the 3D view behind it. */
export function AnimateBar() {
  useEditorVersion();
  const a = editor.anim!, { doc } = editor, clip = a.data(), rigs = AnimateStage.rigs(doc).filter((n) => doc.isAncestor(doc.service('Workspace')!.id, n.id)), clips = clipsIn(doc);
  const track = useRef<HTMLDivElement>(null), drag = useRef<{ key: string | null; depth: number } | null>(null), [menu, setMenu] = useState<'new' | 'use' | null>(null), [span, setSpan] = useState(2);
  const model = a.model && doc.get(a.model), part = editor.selection[0] && a.joint(editor.selection[0]) ? editor.selection[0]! : null, name = part && doc.need(part).name;
  const long = Math.max(span, (clip?.length ?? 0) + 0.25), here = clip?.keys.find((k) => Math.abs(k.t - a.time) < FRAME / 2);
  useEffect(() => { if (a.model) { editor.focusView([a.model], 11); if (viewport) { viewport.target.y -= 1.6; viewport.yaw = Math.PI - 0.6; viewport.pitch = 0.18; } } }, [a, a.model]);
  const addRig = (kind: 'r15' | 'r6') => { const at = editor.lookPoint(); editor.attempt(() => doc.transact('Add character', () => { const ws = doc.service('Workspace')!.id, c = M.at([Math.round(at[0]), at[1] + 3, Math.round(at[2])]), look = { skin: [245, 205, 48], shirt: [52, 120, 200], legs: [60, 70, 90] } as const, l = { skin: [...look.skin], shirt: [...look.shirt], legs: [...look.legs] } as Parameters<typeof humanoid15>[4]; const id = kind === 'r15' ? humanoid15(doc, ws, 'Character', c, l) : humanoid(doc, ws, 'Character', c, l); const root = doc.children(id).find((x) => x.name === 'HumanoidRootPart')!; doc.setProp(root.id, 'Anchored', pv('bool', true)); editor.selection = [id]; a.model = null; a.pick(id); })); };
  const make = (p: Preset | null) => { setMenu(null); editor.attempt(() => doc.transact('New animation', () => { a.setClip(p ? addPreset(doc, p, a.joints) : newClip(doc, 'Animation')); })); a.setClip(clipsIn(doc).find((c) => c.id === a.clip)?.id ?? null); if (p) a.playing = true; };
  const timeAt = (x: number) => { const r = track.current!.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left - 12) / (r.width - 24))) * long; };
  const turn = part ? a.turn(part) : M.identity();
  const angles = part ? euler(turn) : [0, 0, 0];
  if (!model) return <div className="glass rise absolute bottom-3 left-1/2 z-10 w-[min(420px,94%)] -translate-x-1/2 p-4 text-center"><p className="mb-3">Animations need a character, or any model whose parts are joined by Motor6Ds.</p><div className="flex justify-center gap-2"><button type="button" className="btn btn-main" onClick={() => addRig('r15')}>Add a player-shaped character</button><button type="button" className="btn btn-line" onClick={() => addRig('r6')}>Simple (six limbs)</button></div></div>;
  return <section aria-label="Animation" className="glass absolute inset-x-2 bottom-2 z-10 grid gap-1.5 p-2">
    <div className="flex flex-wrap items-center gap-1">
      <IconButton label="Back to the start" disabled={!clip} onClick={() => a.seek(0)}><SkipBack size={18} /></IconButton>
      <IconButton label={a.playing ? 'Pause' : 'Play'} className="btn-go" disabled={!clip || clip.length <= 0} onClick={() => { if (!a.playing && clip && a.time >= clip.length) a.time = 0; a.playing = !a.playing; editor.bump(); }}>{a.playing ? <Pause size={18} /> : <Play size={18} fill="currentColor" />}</IconButton>
      <output className="w-14 font-mono text-[13px]">{a.time.toFixed(2)}s</output>
      <select aria-label="Character" className="field !w-32" value={a.model!} onChange={(e) => { a.model = null; a.pick(e.target.value); editor.select([]); }}>{rigs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
      {clip && <select aria-label="Animation" className="field !w-32" value={clip.id} onChange={(e) => { a.setClip(e.target.value); editor.bump(); }}>{clips.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      <button type="button" className={`btn ${clip ? '' : 'btn-main'}`} aria-expanded={menu === 'new'} onClick={() => setMenu(menu === 'new' ? null : 'new')}><Plus size={17} />New</button>
      {clip && <><IconButton label={clip.loop ? 'Repeats' : 'Plays once'} on={clip.loop} onClick={() => { doc.transact('Loop', () => doc.setProp(clip.id, 'Loop', pv('bool', !clip.loop))); }}><Repeat size={17} /></IconButton>
        <button type="button" className="btn" aria-expanded={menu === 'use'} onClick={() => setMenu(menu === 'use' ? null : 'use')}><WandSparkles size={17} />Use it</button></>}
      <span className="flex-1" />
      {clip && <><button type="button" className="btn" onClick={() => a.keyAll()}><Diamond size={15} />Key pose</button>
        <IconButton label="Copy the first pose here" disabled={!clip.keys.length || a.time < FRAME} onClick={() => a.copyKey(clip.keys[0]!.t, a.time)}><Copy size={17} /></IconButton>
        <IconButton label="Delete this keyframe" disabled={!here} onClick={() => here && a.removeKey(here.id)}><Trash2 size={17} className="text-bad" /></IconButton></>}
    </div>
    {clip && <div ref={track} role="slider" tabIndex={0} aria-label="Time" aria-valuemin={0} aria-valuemax={long} aria-valuenow={a.time} aria-valuetext={`${a.time.toFixed(2)} seconds`} className="relative h-12 touch-none rounded-lg border border-line bg-surface select-none"
      onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); a.seek(a.time + (e.key === 'ArrowLeft' ? -FRAME : FRAME)); } }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const k = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key ?? null; drag.current = { key: k, depth: doc.undoDepth }; a.seek(k ? clip.keys.find((x) => x.id === k)!.t : timeAt(e.clientX)); }}
      onPointerMove={(e) => { const d = drag.current; if (!d) return; if (d.key) { if (Math.abs(timeAt(e.clientX) - (clip.keys.find((x) => x.id === d.key)?.t ?? 0)) > FRAME) { a.moveKey(d.key, timeAt(e.clientX), d.depth); editor.bump(); } } else a.seek(timeAt(e.clientX)); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      <div className="absolute inset-x-3 inset-y-0">
        {Array.from({ length: Math.floor(long / 0.25) + 1 }, (_, i) => <i key={i} className={`absolute top-0 border-l border-line ${i % 4 ? 'h-1.5' : 'h-3'}`} style={{ left: `${((i * 0.25) / long) * 100}%` }}>{i % 4 === 0 && <span className="absolute top-0 left-1 font-mono text-[10px] text-muted not-italic">{i / 4}s</span>}</i>)}
        <i className="absolute bottom-0 h-1 rounded bg-primary/40" style={{ left: 0, width: `${(clip.length / long) * 100}%` }} />
        {clip.keys.map((k) => { const own = !name || k.poses.some((p) => p.part === name && p.weight > 0); return <button key={k.id} type="button" data-key={k.id} aria-label={`Keyframe at ${k.t.toFixed(2)} seconds`} className="absolute top-3 grid h-9 w-8 -translate-x-1/2 place-items-center" style={{ left: `${(k.t / long) * 100}%` }}><i className={`pointer-events-none size-3.5 rotate-45 rounded-[3px] border-2 ${here?.id === k.id ? 'border-text bg-primary' : own ? 'border-primary bg-primary' : 'border-muted bg-surface'}`} /></button>; })}
        <i className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-bad" style={{ left: `${(a.time / long) * 100}%` }} />
      </div>
    </div>}
    {clip && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
      {name && part ? <><b>{name.replace(/([a-z])([A-Z])/g, '$1 $2')}</b>{(['Swing', 'Twist', 'Side'] as const).map((t, i) => <label key={t} className="flex min-w-32 flex-1 items-center gap-1.5">{t}<input type="range" min={-180} max={180} step={1} value={angles[i]} aria-label={`${t}, degrees`} className="min-w-0 flex-1 accent-[var(--c-primary)]" onPointerDown={() => { drag.current = { key: null, depth: doc.undoDepth }; }} onPointerUp={() => { drag.current = null; }} onChange={(e) => { const v = [...angles] as [number, number, number]; v[i] = Number(e.target.value); a.key(part, M.withPos(turnOf(...v), M.pos(turn)), drag.current?.depth); }} /><output className="w-9 text-right font-mono">{angles[i]}°</output></label>)}
        <select aria-label="How it moves to the next keyframe" className="field !w-40" value={EASE.findIndex(([, e]) => e[0] === a.easing[0] && e[1] === a.easing[1])} onChange={(e) => { a.easing = EASE[Number(e.target.value)]![1]; a.key(part, turn); editor.bump(); }}>{EASE.map(([t], i) => <option key={t} value={i}>{t}</option>)}</select></>
        : <span className="text-muted">Drag a limb to pose it. Each change makes a keyframe at the red line.</span>}
      <label className="flex items-center gap-1.5">Length shown<select className="field !w-20" value={span} onChange={(e) => setSpan(Number(e.target.value))}>{[1, 2, 4, 8, 15, 30].map((s) => <option key={s} value={s}>{s} s</option>)}</select></label>
      <Commit label="Animation name" className="!w-32" value={clip.name} onCommit={(t) => doc.transact('Rename', () => doc.rename(clip.id, t))} />
    </div>}
    {menu === 'new' && <div className="glass rise absolute bottom-full left-2 z-20 mb-2 grid w-64 grid-cols-2 gap-1 p-2"><button type="button" className="btn btn-line col-span-2" onClick={() => make(null)}>Blank</button>{(Object.keys(PRESETS) as Preset[]).map((p) => <button key={p} type="button" className="btn !justify-start" onClick={() => make(p)}>{p}</button>)}</div>}
    {menu === 'use' && clip && <div className="glass rise absolute bottom-full left-2 z-20 mb-2 grid w-[min(340px,94%)] gap-1 p-2">
      {([[`${model.name} walks with it`, 'WalkClip', { model: model.id }], [`${model.name} stands with it`, 'IdleClip', { model: model.id }], ['Every player walks with it', 'WalkClip', 'players'], ['Every player stands with it', 'IdleClip', 'players']] as const).map(([t, when, who]) => <button key={t} type="button" className="btn !justify-start" onClick={() => { editor.attempt(() => { useClip(doc, clip.id, when, who); editor.toast('Done. Press Play to see it.', 'ok'); }); setMenu(null); }}>{t}</button>)}
      <button type="button" className="btn !justify-start" onClick={() => { editor.attempt(() => doc.transact('Add Animation', () => { const rs = doc.service('ReplicatedStorage')!.id; editor.selection = [doc.create('Animation', rs, { name: clip.name, props: { AnimationId: pv('ContentId', `studior://clip/${clip.name}`) } })]; })); editor.toast('Added to ReplicatedStorage. The clip is uploaded when you publish.', 'ok'); setMenu(null); }}>Make an Animation object for Animator</button>
      <p className="px-2 pt-1 text-[12.5px] text-muted">From a LocalScript, with nothing uploaded:</p><code className="rounded bg-surface px-2 py-1.5 font-mono text-[12px] select-all">require(game.ReplicatedStorage.Clips).play(model, "{clip.name}")</code>
    </div>}
  </section>;
}
/** The three slider angles for a turn made by turnOf: Z, then X, then Y. */
function euler(c: ReturnType<typeof M.identity>): [number, number, number] {
  const deg = (r: number) => Math.round((r * 180) / Math.PI) || 0, sx = Math.max(-1, Math.min(1, c[10]));
  return Math.abs(sx) > 0.9999 ? [deg(Math.asin(sx)), 0, deg(Math.atan2(c[6], c[3]))] : [deg(Math.asin(sx)), deg(Math.atan2(-c[9], c[11])), deg(Math.atan2(-c[4], c[7]))];
}
