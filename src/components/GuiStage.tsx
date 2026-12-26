import { useEffect, useMemo, useRef, useState } from 'react';
import { AlignCenterHorizontal, AlignCenterVertical, Copy, Plus, Trash2 } from 'lucide-react';
import { editor, useEditorVersion } from '@/editor/editor';
import { GuiDom } from '@/scene/gui/dom';
import { addPiece, alignGui, convertGui, dragGui, PIECES, placedByLayout, reviewGui, snapGui, type Unit } from '@/scene/gui/edit';
import { browserMeasure, layoutGui } from '@/scene/gui/layout';
import { isA } from '@/scene/reflection';
import { pv } from '@/scene/values/types';
import { imageUrl } from './assets';
import { Commit, IconButton } from './ui';

const SCREENS: [string, number, number][] = [['iPhone', 844, 390], ['iPad', 1180, 820], ['Monitor', 1920, 1080], ['Small phone', 667, 375]];
type Handle = 'move' | 'l' | 'r' | 't' | 'b' | 'tl' | 'tr' | 'bl' | 'br';
const HANDLES: [Handle, number, number][] = [['tl', 0, 0], ['t', 0.5, 0], ['tr', 1, 0], ['l', 0, 0.5], ['r', 1, 0.5], ['bl', 0, 1], ['b', 0.5, 1], ['br', 1, 1]];

/** The interface editor: the game's screens at a device's size, moved and resized by touch. */
export function GuiStage() {
  const v = useEditorVersion(), { doc } = editor, sg = doc.service('StarterGui')?.id ?? '';
  const [dev, setDev] = useState(0), [unit, setUnit] = useState<Unit>('scale'), [fit, setFit] = useState(1), [lines, setLines] = useState<['x' | 'y', number][]>([]), [menu, setMenu] = useState(false), [checks, setChecks] = useState(false);
  const host = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), dom = useRef<GuiDom | null>(null), drag = useRef<{ id: string; how: Handle; x: number; y: number; depth: number; start: { x: number; y: number; w: number; h: number }; done: [number, number] } | null>(null);
  const [name, w, h] = SCREENS[dev]!, sel = editor.selection[0] ?? '', node = doc.get(sel);
  const boxes = useMemo(() => doc.children(sg).filter((s) => s.cls === 'ScreenGui' && doc.prop(s.id, 'Enabled')?.v !== false).flatMap((s) => layoutGui(doc, s.id, w, h, browserMeasure)), [doc, sg, w, h, v]);
  const box = boxes.find((b) => b.id === sel && isA(b.node.cls, 'GuiObject'));
  useEffect(() => { const d = new GuiDom(doc, { fire: () => {} }, imageUrl); d.editing = true; frame.current!.prepend(d.root); dom.current = d; return () => { d.root.remove(); dom.current = null; }; }, [doc]);
  useEffect(() => { dom.current?.update(sg || null, w, h); }, [doc, sg, w, h, v]);
  useEffect(() => { const el = host.current!, size = () => setFit(Math.min((el.clientWidth - 32) / w, (el.clientHeight - 230) / h)); size(); const o = new ResizeObserver(size); o.observe(el); return () => o.disconnect(); }, [w, h]);

  const parentBox = (id: string) => { const p = boxes.find((b) => b.id === doc.get(id)?.parent); return p && isA(p.node.cls, 'GuiObject') ? p : { x: 0, y: 0, w, h, id: '' }; };
  const at = (e: React.PointerEvent) => { const r = frame.current!.getBoundingClientRect(); return [(e.clientX - r.left) / fit, (e.clientY - r.top) / fit] as const; };
  const down = (e: React.PointerEvent, how: Handle) => {
    const [x, y] = at(e);
    let id = sel;
    if (how === 'move' && !(box && x >= box.x && y >= box.y && x <= box.x + box.w && y <= box.y + box.h && doc.get(sel)?.children.every((c) => !boxes.some((b) => b.id === c && isA(b.node.cls, 'GuiObject') && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h)))) {
      const hit = boxes.filter((b) => isA(b.node.cls, 'GuiObject') && doc.prop(b.id, 'Visible')?.v !== false && x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h).at(-1);
      if (!hit) { editor.select([]); return; }
      id = hit.id;
      editor.select([id]);
    }
    const b = boxes.find((k) => k.id === id)!;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id, how, x, y, depth: doc.undoDepth, start: { x: b.x, y: b.y, w: b.w, h: b.h }, done: [0, 0] };
    e.stopPropagation();
  };
  const move = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const [x, y] = at(e);
    let dx = x - g.x, dy = y - g.y;
    if (Math.hypot(dx, dy) < 4 / fit && !g.done[0] && !g.done[1]) return;
    const p = parentBox(g.id);
    if (editor.snap) {
      const near = [p, ...boxes.filter((b) => b.id !== g.id && b.node.parent === doc.get(g.id)!.parent && isA(b.node.cls, 'GuiObject'))], hx = g.how.includes('l') ? 'l' : g.how.includes('r') ? 'r' : '', hy = g.how.startsWith('t') ? 't' : g.how.startsWith('b') ? 'b' : '';
      const probe = g.how === 'move' ? { ...g.start, x: g.start.x + dx, y: g.start.y + dy } : { x: hx === 'r' ? g.start.x + g.start.w + dx : g.start.x + dx, y: hy === 'b' ? g.start.y + g.start.h + dy : g.start.y + dy, w: 0, h: 0 };
      const s = snapGui(probe, near, 7 / fit);
      if (g.how === 'move' || hx) dx += s.dx;
      if (g.how === 'move' || hy) dy += s.dy;
      setLines(s.lines.filter(([k]) => g.how === 'move' || (k === 'x' ? hx : hy)));
    }
    const sx = dx - g.done[0], sy = dy - g.done[1];
    if (!sx && !sy) return;
    g.done = [dx, dy];
    doc.transact(g.how === 'move' ? 'Move element' : 'Resize element', () => dragGui(doc, g.id, [p.w, p.h], g.how === 'move' ? { dx: sx, dy: sy } : { ...(g.how.includes('l') ? { l: sx } : g.how.includes('r') ? { r: sx } : {}), ...(g.how.startsWith('t') ? { t: sy } : g.how.startsWith('b') ? { b: sy } : {}) }, unit));
    if (doc.undoDepth > g.depth + 1) doc.mergeLast(g.depth);
  };
  const up = () => { drag.current = null; setLines([]); };
  const add = (k: (typeof PIECES)[number]) => editor.attempt(() => doc.transact(`Add ${k}`, () => {
    let into = node && (isA(node.cls, 'GuiObject') || node.cls === 'ScreenGui') ? node.id : doc.children(sg).find((s) => s.cls === 'ScreenGui')?.id;
    into ??= doc.create('ScreenGui', sg || doc.create('StarterGui', 'root'), { props: { ResetOnSpawn: pv('bool', false) } });
    editor.selection = [addPiece(doc, into, k)];
    setMenu(false);
  }));
  const review = checks ? doc.children(sg).filter((s) => s.cls === 'ScreenGui').flatMap((s) => reviewGui(doc, s.id, browserMeasure, SCREENS)) : [];
  const text = node && (isA(node.cls, 'TextLabel') || isA(node.cls, 'TextButton') || node.cls === 'TextBox') ? String(node.props.Text?.v ?? '') : null, own = box && parentBox(sel);
  return <div ref={host} className="absolute inset-0 grid place-items-center overflow-hidden bg-bg" aria-label="Interface editor">
    <div className="relative" style={{ width: w * fit, height: h * fit }}>
      <div ref={frame} className="absolute top-0 left-0 origin-top-left touch-none overflow-hidden rounded-[14px] shadow-[0_0_0_2px_var(--c-line),0_10px_40px_#0004]" style={{ width: w, height: h, transform: `scale(${fit})`, background: 'linear-gradient(#8fb9d6,#c9dde6 55%,#7fa05f 56%,#6d8f50)' }} onPointerDown={(e) => down(e, 'move')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {lines.map(([k, p], i) => <i key={i} className="pointer-events-none absolute z-[9999] bg-[#ff3d8b]" style={k === 'x' ? { left: p, top: 0, bottom: 0, width: 1 / fit } : { top: p, left: 0, right: 0, height: 1 / fit }} />)}
        {box && <div className="pointer-events-none absolute z-[9998]" style={{ left: box.x, top: box.y, width: box.w, height: box.h, boxShadow: `0 0 0 ${2 / fit}px var(--c-primary)` }}>{HANDLES.map(([k, x, y]) => <span key={k} className="pointer-events-auto absolute grid touch-none place-items-center" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: 34 / fit, height: 34 / fit, transform: 'translate(-50%,-50%)' }} onPointerDown={(e) => down(e, k)} onPointerMove={move} onPointerUp={up}><i className="rounded-full border-2 border-white bg-primary" style={{ width: 13 / fit, height: 13 / fit }} /></span>)}</div>}
      </div>
    </div>
    <div className="glass absolute top-[62px] left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 p-1"><select aria-label="Screen" className="field !w-32" value={dev} onChange={(e) => setDev(Number(e.target.value))}>{SCREENS.map(([n], i) => <option key={n} value={i}>{n}</option>)}</select><button type="button" className="btn" aria-pressed={checks} onClick={() => setChecks(!checks)}>Check</button></div>
    {checks && <ul className="glass rise absolute top-[120px] left-1/2 z-20 w-72 -translate-x-1/2 p-3 text-[13px]" role="status">{review.length ? review.map((r) => <li key={r} className="py-0.5">{r}</li>) : <li>Everything fits and is big enough to tap on all {SCREENS.length} screens.</li>}</ul>}
    <div className="glass absolute bottom-2 left-1/2 flex max-w-[98%] -translate-x-1/2 flex-wrap items-center justify-center gap-1 p-1" role="toolbar" aria-label="Interface tools">
      <button type="button" className="btn btn-main" aria-expanded={menu} onClick={() => setMenu(!menu)}><Plus size={17} />Add</button>
      {box && own && <>{text !== null && <Commit label="Text" className="!w-40" value={text} onCommit={(t) => editor.setProp('Text', pv('string', t))} />}
        <button type="button" className="btn text-[13px]" title="Scale stretches with the screen. Pixels stay the same size." onClick={() => { const u = unit === 'scale' ? 'offset' : 'scale'; setUnit(u); editor.attempt(() => doc.transact('Change units', () => convertGui(doc, sel, [own.w, own.h], u))); }}>{unit === 'scale' ? 'Scales' : 'Pixels'}</button>
        <IconButton label="Centre across" disabled={placedByLayout(doc, sel)} onClick={() => doc.transact('Centre', () => alignGui(doc, sel, 0.5, null))}><AlignCenterHorizontal size={18} /></IconButton><IconButton label="Centre down" disabled={placedByLayout(doc, sel)} onClick={() => doc.transact('Centre', () => alignGui(doc, sel, null, 0.5))}><AlignCenterVertical size={18} /></IconButton>
        <IconButton label="Duplicate" onClick={() => editor.duplicate()}><Copy size={18} /></IconButton><IconButton label="Delete" onClick={() => editor.remove()}><Trash2 size={18} className="text-bad" /></IconButton></>}
      {!box && <span className="px-2 text-[13px] text-muted">{boxes.length ? 'Tap something to change it' : 'No screens yet. Add a menu or a label.'}</span>}
    </div>
    {menu && <div className="glass rise absolute bottom-16 left-1/2 z-20 grid w-72 -translate-x-1/2 grid-cols-2 gap-1 p-2">{PIECES.map((k) => <button key={k} type="button" className="btn !justify-start" onClick={() => add(k)}>{k.replace(/([a-z])([A-Z])/g, '$1 $2')}</button>)}</div>}
    <span className="sr-only">{name}</span>
  </div>;
}
