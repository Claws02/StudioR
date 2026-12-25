import { useEffect, useRef, useState } from 'react';
import { ChevronUp, Square, Terminal } from 'lucide-react';
import { editor, useEditorVersion } from '@/editor/editor';
import { type Hud, Player } from '@/preview/player';
import type { OutLine } from '@/preview/session';
import { kv } from '@/storage/db';
import { imageElement, imageUrl } from './assets';
import { Output } from './Output';
import { IconButton } from './ui';

/** Data stores for the preview: kept per project in this browser. */
async function openStore(project: string) {
  const key = `datastore:${project}`, data = new Map(Object.entries((await kv.get<Record<string, unknown>>(key).catch(() => undefined)) ?? {}));
  let timer = 0;
  const save = () => { clearTimeout(timer); timer = window.setTimeout(() => void kv.set(key, Object.fromEntries(data)), 300); };
  return { get: (k: string) => data.get(k), set: (k: string, v: unknown) => { data.set(k, v); save(); }, remove: (k: string) => { data.delete(k); save(); }, list: (p: string) => [...data].filter(([k]) => k.startsWith(p)) };
}

export let activePlayer: Player | null = null;
export function PlayView() {
  useEditorVersion();
  const canvas = useRef<HTMLCanvasElement>(null), overlay = useRef<HTMLDivElement>(null), player = useRef<Player | null>(null);
  const [hud, setHud] = useState<Hud | null>(null), [err, setErr] = useState(''), [log, setLog] = useState(false), [knob, setKnob] = useState<[number, number] | null>(null);
  const touch = matchMedia('(pointer: coarse)').matches;
  useEffect(() => {
    let p: Player | null = null, alive = true;
    void (async () => {
      try {
        const store = await openStore(editor.projectId ?? 'unsaved');
        if (!alive || !canvas.current || !overlay.current) return;
        p = new Player(canvas.current, overlay.current, {
          store, touch, name: 'Player1', image: imageUrl, imageEl: (u) => imageElement(u, () => {}), hud: setHud,
          out: (l: OutLine) => editor.log({ level: l.level, text: l.text, from: `${l.script || 'Preview'} · ${l.side}` }),
        });
        player.current = p;
        activePlayer = p;
        await p.start(editor.doc);
        canvas.current?.focus();
      } catch (e) { if (alive) setErr(e instanceof Error ? e.message : String(e)); }
    })();
    return () => { alive = false; p?.stop(); player.current = null; activePlayer = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pad = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / (r.width / 2.4), y = (e.clientY - r.top - r.height / 2) / (r.height / 2.4), l = Math.max(1, Math.hypot(x, y));
    setKnob([x / l, y / l]);
    player.current?.setStick(x / l, -y / l);
  };
  const errors = editor.output.filter((l) => l.level === 'error').length;
  return <div data-theme="dark" className="fixed inset-0 z-40 bg-black text-ink" role="application" aria-label="Play-test">
    <canvas ref={canvas} tabIndex={0} className="size-full outline-none" aria-label="Game. WASD to walk, Space to jump, drag to look." />
    <div ref={overlay} className="pointer-events-none absolute inset-0 z-10" />
    <div className="absolute top-[max(8px,env(safe-area-inset-top))] left-2 z-20 flex items-center gap-2">
      <button type="button" className="btn glass !bg-bad !text-black" onClick={() => editor.set({ playing: false })}><Square size={16} fill="currentColor" />Stop</button>
      <IconButton label="Output" on={log} className="glass" onClick={() => setLog(!log)}><Terminal size={18} />{errors > 0 && <span className="rounded bg-bad px-1 text-[11px] font-bold text-black">{errors}</span>}</IconButton>
    </div>
    <p className="pointer-events-none absolute inset-x-0 bottom-0 z-10 pb-0.5 text-center text-[11px] text-white/80 [text-shadow:0_1px_2px_#000]">StudioR preview, close to Roblox but not the real engine{hud ? ` · ${hud.fps} fps` : ''}</p>
    {!hud && !err && <p className="absolute inset-0 grid place-items-center text-white">Starting the game…</p>}
    {err && <div className="absolute inset-0 z-30 grid place-items-center bg-bg p-6"><p>The preview could not start: {err}</p></div>}
    {hud && <>
      {hud.board.some((b) => b.stats.length) && <table className="glass absolute top-2 right-2 z-20 text-[13px]"><thead><tr><th className="px-2 py-1 text-left">People</th>{hud.board[0]!.stats.map(([n]) => <th key={n} className="px-2">{n}</th>)}</tr></thead><tbody>{hud.board.map((b) => <tr key={b.name}><td className="px-2 py-1">{b.name}</td>{b.stats.map(([n, v]) => <td key={n} className="px-2 text-center font-mono">{v}</td>)}</tr>)}</tbody></table>}
      {hud.health < hud.max && <div className="absolute top-2 left-1/2 z-20 h-3 w-44 -translate-x-1/2 overflow-hidden rounded-full bg-black/60" role="meter" aria-label="Health" aria-valuenow={Math.round(hud.health)} aria-valuemax={hud.max}><i className="block h-full bg-game" style={{ width: `${(hud.health / hud.max) * 100}%`, background: hud.health / hud.max < 0.3 ? 'var(--c-danger)' : 'var(--c-success)' }} /></div>}
      {hud.dead && <p className="pointer-events-none absolute inset-x-0 top-1/3 z-20 text-center text-2xl font-semibold text-white [text-shadow:0_2px_8px_#000]">Respawning…</p>}
      {hud.notice && <div className="glass rise absolute right-2 bottom-28 z-20 max-w-72 p-3"><b>{hud.notice.title}</b><p>{hud.notice.text}</p></div>}
      {hud.prompt && <button type="button" className="glass absolute bottom-32 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 overflow-hidden px-4 py-2.5" onPointerDown={() => player.current?.hold(hud.prompt!.id)} onPointerUp={() => player.current?.release()} onPointerLeave={() => player.current?.release()}>
        <i className="absolute inset-y-0 left-0 bg-primary/40" style={{ width: `${hud.prompt.hold * 100}%` }} /><kbd className="relative rounded border border-current px-2 font-mono">{touch ? 'Hold' : 'E'}</kbd><span className="relative text-left"><small className="block text-muted">{hud.prompt.object}</small>{hud.prompt.action}</span></button>}
      {hud.tools.length > 0 && <div className="absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 gap-1">{hud.tools.map((t, i) => <button key={t.id} type="button" aria-pressed={t.on} className="btn glass !size-14 !flex-col !gap-0 !p-1 text-[11px]" onClick={() => player.current?.equip(t.id)}><small className="text-muted">{i + 1}</small><span className="w-full truncate">{t.name}</span></button>)}</div>}
      {hud.buttons.length > 0 && <div className="absolute right-3 bottom-32 z-20 grid gap-2">{hud.buttons.map((b) => <button key={b.name} type="button" className="glass size-16 rounded-full text-[12px]" onPointerDown={() => player.current?.action(b.name, 'Begin')} onPointerUp={() => player.current?.action(b.name, 'End')}>{b.title}</button>)}</div>}
      {touch && <>
        <div className="absolute bottom-6 left-4 z-20 size-36 touch-none rounded-full bg-white/10 shadow-[inset_0_0_0_2px_#fff5]" aria-label="Move" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pad(e); }} onPointerMove={(e) => { if (knob) pad(e); }} onPointerUp={() => { setKnob(null); player.current?.setStick(0, 0); }} onPointerCancel={() => { setKnob(null); player.current?.setStick(0, 0); }}><i className="absolute top-1/2 left-1/2 size-14 rounded-full bg-white/50" style={{ transform: `translate(calc(-50% + ${(knob?.[0] ?? 0) * 46}px), calc(-50% + ${(knob?.[1] ?? 0) * 46}px))` }} /></div>
        <button type="button" aria-label="Jump" className="absolute right-6 bottom-8 z-20 grid size-20 touch-none place-items-center rounded-full bg-white/20 text-white shadow-[inset_0_0_0_2px_#fff5]" onPointerDown={() => player.current?.jump()}><ChevronUp size={38} /></button>
      </>}
    </>}
    {log && <div className="glass absolute inset-x-2 bottom-2 z-30 flex h-[42%] flex-col overflow-hidden md:right-auto md:w-[560px]"><Output onClose={() => setLog(false)} run={(code, side) => player.current?.session.eval(code, side) ?? ''} /></div>}
  </div>;
}
