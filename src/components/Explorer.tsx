import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Plus, Search, X } from 'lucide-react';
import { editor, useEditorVersion } from '@/editor/editor';
import { ROOT } from '@/scene/doc';
import { isScript } from '@/scripting/project';
import { ClassIcon } from './icons';
import { Commit, IconButton } from './ui';

interface Row { id: string; depth: number; kids: boolean; open: boolean }
const HOME_ORDER = ['Workspace', 'Players', 'Lighting', 'ReplicatedFirst', 'ReplicatedStorage', 'ServerScriptService', 'ServerStorage', 'StarterGui', 'StarterPack', 'StarterPlayer', 'Teams', 'SoundService', 'TextChatService'];
/** Services nobody edits are kept in the file but out of the way. */
const QUIET = (cls: string) => !HOME_ORDER.includes(cls);

/** The project tree. Only the rows on screen are drawn, so a place with tens of thousands of parts stays quick. */
export function Explorer({ onInsert }: { onInsert: () => void }) {
  const version = useEditorVersion();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const find = useDeferredValue(query.trim().toLowerCase());
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0), [height, setHeight] = useState(600);
  const rowH = matchMedia('(pointer: coarse)').matches ? 36 : 27;
  const doc = editor.doc;

  const rows = useMemo(() => {
    const out: Row[] = [];
    const roots = [...doc.children(ROOT)].filter((n) => showAll || !QUIET(n.cls) || n.children.length > 0).sort((a, b) => (HOME_ORDER.indexOf(a.cls) + 1 || 99) - (HOME_ORDER.indexOf(b.cls) + 1 || 99));
    if (find) {
      const [cls, name] = find.startsWith('class:') ? [find.slice(6), ''] : ['', find];
      for (const r of roots) for (const n of doc.walk(r.id)) if (cls ? n.cls.toLowerCase().includes(cls) : n.name.toLowerCase().includes(name) || n.cls.toLowerCase() === name) { out.push({ id: n.id, depth: 0, kids: false, open: false }); if (out.length > 2000) return out; }
      return out;
    }
    const add = (id: string, depth: number) => { const n = doc.need(id), is = open.has(id); out.push({ id, depth, kids: n.children.length > 0, open: is }); if (is) for (const c of n.children) add(c, depth + 1); };
    for (const r of roots) add(r.id, 0);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, open, find, showAll, doc]);

  const last = editor.selection[editor.selection.length - 1];
  // Show where the selection is: open its parents and scroll to it.
  useEffect(() => {
    if (!last || find) return;
    const up: string[] = [];
    for (let n = doc.get(last); n?.parent && n.parent !== ROOT; n = doc.get(n.parent)) up.push(n.parent);
    if (up.some((id) => !open.has(id))) setOpen(new Set([...open, ...up]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);
  useEffect(() => {
    const i = rows.findIndex((r) => r.id === last), el = box.current;
    if (i < 0 || !el) return;
    const y = i * rowH;
    if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - rowH) el.scrollTop = Math.max(0, y - el.clientHeight / 3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last, rows.length]);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setHeight(el.clientHeight)); ro.observe(el); return () => ro.disconnect(); }, []);

  const toggle = (id: string) => { const s = new Set(open); if (s.has(id)) s.delete(id); else s.add(id); setOpen(s); };
  const first = Math.max(0, Math.floor(top / rowH) - 6), shown = rows.slice(first, first + Math.ceil(height / rowH) + 12);
  const drop = (target: string, ids: string[]) => editor.attempt(() => doc.transact('Move in tree', () => { for (const id of doc.topmost(ids)) if (doc.need(id).parent !== ROOT && id !== target && doc.need(id).parent !== target) doc.move(id, target); }));

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex items-center gap-1 border-b border-line p-1.5">
      <label className="field flex items-center gap-1.5 py-0"><Search size={15} className="shrink-0 text-muted" />
        <input className="w-full min-w-0 bg-transparent py-1 outline-none" placeholder="Search, or class:Script" aria-label="Search the project" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} autoCapitalize="off" autoCorrect="off" />
        {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}
      </label>
      <IconButton label="Insert object" onClick={onInsert}><Plus size={18} /></IconButton>
    </div>
    <div ref={box} className="scroll min-h-0 flex-1" role="tree" aria-label="Explorer" aria-multiselectable="true" tabIndex={0} onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      onKeyDown={(e) => {
        const i = rows.findIndex((r) => r.id === last), r = rows[i];
        if (e.key === 'ArrowDown' && rows[i + 1]) editor.select([rows[i + 1]!.id]);
        else if (e.key === 'ArrowUp' && rows[i - 1]) editor.select([rows[i - 1]!.id]);
        else if (e.key === 'ArrowRight' && r && !r.open && r.kids) toggle(r.id);
        else if (e.key === 'ArrowLeft' && r?.open) toggle(r.id);
        else if (e.key === 'F2' && last) setRenaming(last);
        else if (e.key === 'Enter' && last && isScript(doc.need(last).cls)) editor.openScript(last);
        else return;
        e.preventDefault(); e.stopPropagation();
      }}>
      <div style={{ height: rows.length * rowH + 44, position: 'relative' }}>
        {shown.map((r, i) => {
          const n = doc.get(r.id);
          if (!n) return null;
          return <TreeRow key={r.id} id={r.id} y={(first + i) * rowH} h={rowH} depth={r.depth} name={n.name} cls={n.cls} kids={r.kids} open={r.open} selected={editor.selection.includes(r.id)} renaming={renaming === r.id} path={find ? doc.path(n.parent ?? ROOT) : ''} toggle={toggle} rename={setRenaming} drop={drop} />;
        })}
        {!find && <button type="button" className="absolute left-0 h-[40px] px-4 text-[12px] text-muted underline" style={{ top: rows.length * rowH }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide engine services' : 'Show engine services'}</button>}
      </div>
    </div>
  </div>;
}

const TreeRow = memo(function TreeRow(p: { id: string; y: number; h: number; depth: number; name: string; cls: string; kids: boolean; open: boolean; selected: boolean; renaming: boolean; path: string; toggle: (id: string) => void; rename: (id: string | null) => void; drop: (to: string, ids: string[]) => void }) {
  const [over, setOver] = useState(false);
  const taps = useRef(0);
  return <div role="treeitem" aria-selected={p.selected} aria-level={p.depth + 1} {...(p.kids ? { 'aria-expanded': p.open } : {})} draggable={!p.renaming}
    className={`absolute inset-x-0 flex items-center gap-1.5 pr-2 ${p.selected ? 'bg-primary/25' : 'hover:bg-ink/5'} ${over ? 'ring-2 ring-primary ring-inset' : ''}`} style={{ top: p.y, height: p.h, paddingLeft: 2 + p.depth * 14 }}
    onDragStart={(e) => { e.dataTransfer.setData('text/studior', JSON.stringify(p.selected ? editor.selection : [p.id])); e.dataTransfer.effectAllowed = 'move'; }}
    onDragOver={(e) => { if (e.dataTransfer.types.includes('text/studior')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
    onDrop={(e) => { e.preventDefault(); setOver(false); try { p.drop(p.id, JSON.parse(e.dataTransfer.getData('text/studior')) as string[]); } catch { /* not one of ours */ } }}
    onClick={(e) => {
      const now = performance.now(), again = now - taps.current < 380;
      taps.current = now;
      if (again) { if (isScript(p.cls)) editor.openScript(p.id); else if (p.selected) editor.focusView([p.id]); return; }
      editor.select([p.id], e.shiftKey || e.metaKey || e.ctrlKey);
    }} onDoubleClick={(e) => { if (!isScript(p.cls) && e.altKey) p.rename(p.id); }}>
    <button type="button" tabIndex={-1} aria-hidden className={`grid h-full w-6 shrink-0 place-items-center text-muted ${p.kids ? '' : 'invisible'}`} onClick={(e) => { e.stopPropagation(); p.toggle(p.id); }}><ChevronRight size={14} className={p.open ? 'rotate-90' : ''} /></button>
    <ClassIcon cls={p.cls} />
    {p.renaming ? <Commit label="Name" value={p.name} onCommit={(v) => { editor.attempt(() => editor.doc.transact('Rename', () => editor.doc.rename(p.id, v))); p.rename(null); }} className="!min-h-0 py-0" /> : <span className="truncate">{p.name}{p.path && <span className="ml-2 text-[12px] text-muted">{p.path}</span>}</span>}
  </div>;
});
