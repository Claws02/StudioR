import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Box, Copy, Crosshair, Group, Home, Magnet, Maximize2, MousePointer2, Move, Rotate3d, Scaling, SquareDashedMousePointer, Trash2, Ungroup } from 'lucide-react';
import { editor, type Tool, useEditorVersion } from '@/editor/editor';
import { Viewport } from '@/editor/viewport';
import { boundsOf } from '@/scene/pick';
import { imageElement } from './assets';
import { IconButton } from './ui';

export let viewport: Viewport | null = null;
const TOOLS: [Tool, string, typeof Box][] = [['select', 'Select (1)', MousePointer2], ['move', 'Move (2)', Move], ['scale', 'Resize (3)', Scaling], ['rotate', 'Rotate (4)', Rotate3d]];
const STEPS = [0.05, 0.25, 0.5, 1, 2, 4], ANGLES = [1, 5, 15, 30, 45, 90];

/** The 3D world with its floating tools. */
export function ViewportPane({ hidden }: { hidden: boolean }) {
  useEditorVersion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null), [menu, setMenu] = useState<{ x: number; y: number } | null>(null), [read, setRead] = useState<{ t: string; x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(''), [views, setViews] = useState(false), [snapMenu, setSnapMenu] = useState(false), [many, setMany] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    let v: Viewport, gone = 0;
    try { v = new Viewport(canvas.current, editor); } catch (e) { setFailed(e instanceof Error ? e.message : String(e)); return; }
    viewport = v;
    (window as unknown as { studior: unknown }).studior = { editor, viewport: v };
    v.view.image = (u) => imageElement(u, () => { v.view.invalidateImages(); v.invalidate(); });
    v.onMarquee = setBox;
    v.onMenu = (x, y, id) => { if (id && !editor.selectedParts.includes(id)) editor.select([editor.outermost(id)]); setMenu({ x, y }); };
    v.onReadout = (t, x, y) => { setRead({ t, x, y }); clearTimeout(gone); gone = window.setTimeout(() => setRead(null), 900); };
    return () => { v.dispose(); viewport = null; };
  }, []);
  useEffect(() => { viewport?.animate(editor.anim); });
  useEffect(() => { if (viewport) { viewport.paused = hidden; if (!hidden) viewport.resize(); } }, [hidden]);
  const sel = editor.selection.length, b = sel ? boundsOf(editor.doc, editor.selectedParts) : null;
  const size = b && b.hi.map((h, i) => Math.round((h - b.lo[i]!) * 100) / 100).join(' × ');
  const item = (label: string, Icon: typeof Box, fn: () => void, off = false) => <button key={label} type="button" role="menuitem" disabled={off} className="btn w-full !justify-start" onClick={() => { fn(); setMenu(null); }}><Icon size={16} />{label}</button>;
  return <div className="absolute inset-0" aria-label="3D view">
    <canvas ref={canvas} className="size-full" tabIndex={-1} aria-label="3D world. Drag to orbit, pinch to zoom, tap a part to select it." />
    {failed && <div className="absolute inset-0 grid place-items-center bg-bg p-6 text-center"><p>The 3D view could not start: {failed}. StudioR needs WebGL 2, which every iPad on iPadOS 15 or later has.</p></div>}
    {box && <i className="pointer-events-none absolute border-2 border-primary bg-primary/15" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
    {read && <output className="glass pointer-events-none absolute px-2 py-1 font-mono text-[13px]" style={{ left: read.x + 26, top: read.y - 44 }}>{read.t}</output>}

    {!editor.anim && <div className="glass absolute top-2 left-2 flex flex-col gap-0.5 p-1" role="toolbar" aria-label="Edit tools" aria-orientation="vertical">
      {TOOLS.map(([t, label, Icon]) => <IconButton key={t} label={label} on={editor.tool === t} onClick={() => editor.set({ tool: t })}><Icon size={20} /></IconButton>)}
      <hr className="border-line" />
      <IconButton label="Add to selection with each tap" on={many} onClick={() => { setMany(!many); if (viewport) viewport.addMode = !many; }}><SquareDashedMousePointer size={20} /></IconButton>
      <IconButton label={`Snapping ${editor.snap ? 'on' : 'off'}`} on={editor.snap} onClick={() => setSnapMenu(!snapMenu)}><Magnet size={20} /></IconButton>
    </div>}
    {snapMenu && !editor.anim && <div className="glass rise absolute top-2 left-[60px] z-20 grid w-56 gap-2 p-3">
      <label className="flex items-center justify-between">Snap to grid<input type="checkbox" className="size-5 accent-[var(--c-primary)]" checked={editor.snap} onChange={(e) => editor.set({ snap: e.target.checked })} /></label>
      <label className="flex items-center justify-between gap-2">Studs<select className="field !w-24" value={editor.gridStep} onChange={(e) => editor.set({ gridStep: Number(e.target.value) })}>{STEPS.map((s) => <option key={s}>{s}</option>)}</select></label>
      <label className="flex items-center justify-between gap-2">Degrees<select className="field !w-24" value={editor.angleStep} onChange={(e) => editor.set({ angleStep: Number(e.target.value) })}>{ANGLES.map((s) => <option key={s}>{s}</option>)}</select></label>
      <label className="flex items-center justify-between">Handles follow the part<input type="checkbox" className="size-5 accent-[var(--c-primary)]" checked={editor.localSpace} onChange={(e) => editor.set({ localSpace: e.target.checked })} /></label>
      <button type="button" className="btn btn-line" onClick={() => setSnapMenu(false)}>Done</button>
    </div>}

    <div className="glass absolute top-2 right-2 flex gap-0.5 p-1" role="toolbar" aria-label="Camera">
      <IconButton label="Frame selection (F)" onClick={() => editor.focusView(sel ? editor.selection : [editor.doc.service('Workspace')!.id])}><Crosshair size={19} /></IconButton>
      <IconButton label="Camera views" on={views} onClick={() => setViews(!views)}><Maximize2 size={18} /></IconButton>
    </div>
    {views && <div className="glass rise absolute top-[58px] right-2 z-20 grid w-44 p-1">
      {([['home', 'Default view'], ['top', 'Top'], ['front', 'Front'], ['right', 'Right']] as const).map(([k, t]) => <button key={k} type="button" className="btn !justify-start" onClick={() => { viewport?.setView(k); setViews(false); }}>{k === 'home' ? <Home size={16} /> : <Box size={16} />}{t}</button>)}
      <button type="button" className="btn !justify-start" aria-pressed={editor.ortho} onClick={() => editor.set({ ortho: !editor.ortho })}>{editor.ortho ? 'Flat (orthographic)' : 'Perspective'}</button>
    </div>}

    {sel > 0 && !editor.anim && <div className="glass rise absolute bottom-2 left-1/2 flex max-w-[96%] -translate-x-1/2 items-center gap-0.5 p-1" role="toolbar" aria-label="Selection">
      <span className="hidden px-2 font-mono text-[12px] whitespace-nowrap text-muted sm:inline">{sel === 1 ? editor.doc.get(editor.selection[0]!)?.name : `${sel} selected`}{size && ` · ${size}`}</span>
      <IconButton label="Duplicate" onClick={() => editor.duplicate()}><Copy size={18} /></IconButton>
      <IconButton label="Rest on the ground" disabled={!b} onClick={() => editor.dropToGround()}><ArrowDownToLine size={18} /></IconButton>
      <IconButton label="Turn 90° (R)" disabled={!b} onClick={() => editor.turn([0, 1, 0], 90)}><Rotate3d size={18} /></IconButton>
      <IconButton label="Group into a model" onClick={() => editor.group()}><Group size={18} /></IconButton>
      <IconButton label="Ungroup" onClick={() => editor.ungroup()}><Ungroup size={18} /></IconButton>
      <IconButton label="Delete" onClick={() => editor.remove()}><Trash2 size={18} className="text-bad" /></IconButton>
    </div>}
    {menu && <><div className="fixed inset-0 z-30" onPointerDown={() => setMenu(null)} /><div role="menu" className="glass rise absolute z-40 grid w-52 p-1" style={{ left: Math.min(menu.x, (canvas.current?.clientWidth ?? 400) - 215), top: Math.max(4, Math.min(menu.y, (canvas.current?.clientHeight ?? 500) - 400)) }}>
      {item('Copy', Copy, () => editor.copy(), !sel)}{item('Paste', Copy, () => editor.paste(), !editor.clipboard.length)}{item('Duplicate', Copy, () => editor.duplicate(), !sel)}{item('Group into a model', Group, () => editor.group(), !sel)}{item('Ungroup', Ungroup, () => editor.ungroup(), !sel)}
      {item('Align left edges (X)', ArrowDownToLine, () => editor.align(0, 'min'), sel < 2)}{item('Align centres (X)', ArrowDownToLine, () => editor.align(0, 'mid'), sel < 2)}{item('Align centres (Z)', ArrowDownToLine, () => editor.align(2, 'mid'), sel < 2)}{item('Delete', Trash2, () => editor.remove(), !sel)}
    </div></>}
  </div>;
}
