import { useEffect, useRef, useState } from 'react';
import { Check, Download, FilePlus2, FolderOpen, History, Image, Moon, RotateCcw, Trash2 } from 'lucide-react';
import { editor, useEditorVersion } from '@/editor/editor';
import { checkpoint, createProject, currentInfo, exportFile, exportSelection, importFile, openProject, rollback } from '@/app/project';
import { newPlace } from '@/scene/template';
import { pv } from '@/scene/values/types';
import { type Checkpoint, checkpoints, type ProjectInfo, projects } from '@/storage/db';
import { addAsset, imageUrl, LOCAL, removeAsset, useAssets } from './assets';
import { ago, Commit, Dialog, download, Empty, Segmented } from './ui';

type Tab = 'projects' | 'export' | 'history' | 'pictures' | 'settings';
export function ProjectMenu({ tab: first = 'projects', onClose }: { tab?: Tab; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>(first);
  return <Dialog title="Project" onClose={onClose} wide>
    <Segmented label="Section" value={tab} onChange={setTab} options={[['projects', 'Projects'], ['export', 'Export'], ['history', 'History'], ['pictures', 'Pictures'], ['settings', 'Settings']]} />
    <div className="pt-3">{tab === 'projects' ? <Projects onClose={onClose} /> : tab === 'export' ? <Export /> : tab === 'history' ? <Checkpoints onClose={onClose} /> : tab === 'pictures' ? <Pictures /> : <Settings />}</div>
  </Dialog>;
}
function Projects({ onClose }: { onClose: () => void }) {
  useEditorVersion();
  const [list, setList] = useState<ProjectInfo[]>([]), file = useRef<HTMLInputElement>(null), [asking, setAsking] = useState<string | null>(null), [note, setNote] = useState<string[]>([]);
  const refresh = () => void projects.list().then(setList, () => setList([]));
  useEffect(refresh, []);
  return <div className="grid gap-3">
    <label className="grid gap-1"><span className="label">Name of this project</span><Commit label="Project name" value={editor.doc.meta.name} onCommit={(v) => { editor.doc.meta.name = v.trim() || 'Untitled'; const i = currentInfo(); if (i) { i.name = editor.doc.meta.name; void projects.rename(i.id, i.name).then(refresh); } editor.bump(); }} /></label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn btn-main" onClick={() => void createProject(newPlace('New game')).then(onClose)}><FilePlus2 size={16} />New place</button>
      <button type="button" className="btn btn-line" onClick={() => void createProject(newPlace('Empty', false)).then(onClose)}>Empty place</button>
      <button type="button" className="btn btn-line" onClick={() => file.current?.click()}><FolderOpen size={16} />Open a file</button>
      <input ref={file} type="file" hidden aria-label="Choose a Roblox file" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = '';
        if (!f) return;
        try { const r = await importFile(f); if (!r) { onClose(); return; } const n = [`Opened ${r.report.instances} instances.`, ...(r.terrain ? ['Terrain made in StudioR is editable again.'] : []), ...Object.entries(r.report.unknownClasses).map(([c, k]) => `${k} × ${c}: newer than StudioR knows. Kept and exported unchanged.`), ...r.report.losses.map((l) => `Not kept: ${l}`), ...r.report.notes]; setNote(n); editor.toast(n[0]!, 'ok'); refresh(); } catch (x) { setNote([x instanceof Error ? x.message : String(x)]); }
      }} />
    </div>
    <p className="text-[12px] text-muted">Opens .rbxl, .rbxlx, .rbxm, .rbxmx, .rbx and .studior files. Everything stays in this browser until you export it.</p>
    {note.length > 0 && <ul className="card p-3 text-[13px]" role="status">{note.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{list.map((p) => <div key={p.id} className={`card overflow-hidden ${p.id === editor.projectId ? 'ring-2 ring-primary' : ''}`}>
      <button type="button" className="block w-full text-left" onClick={() => void openProject(p.id).then(onClose, (e: Error) => editor.toast(e.message, 'bad'))}>{p.thumb ? <img alt="" src={p.thumb} className="aspect-[8/5] w-full object-cover" /> : <div className="aspect-[8/5] bg-raised" />}<span className="block truncate px-2 pt-1.5 font-medium">{p.name}</span></button>
      <div className="flex items-center gap-1 px-2 pb-1 text-[12px] text-muted"><span className="flex-1">{ago(p.updated)} · {p.parts} parts</span>{p.id !== editor.projectId && <button type="button" className="btn !min-h-8 !min-w-8 !px-1" aria-label={`Delete ${p.name}`} onClick={() => { if (asking === p.id) void projects.remove(p.id).then(() => { setAsking(null); refresh(); }); else setAsking(p.id); }}>{asking === p.id ? <span className="text-bad">Delete for good?</span> : <Trash2 size={14} />}</button>}</div></div>)}</div>
  </div>;
}
function Export() {
  useEditorVersion();
  const [notes, setNotes] = useState<string[] | null>(null);
  const go = (fn: () => ReturnType<typeof exportFile>) => { try { const f = fn(); download(f.bytes, f.name, f.type); setNotes([`Saved ${f.name}, ${(f.bytes.length / 1024).toFixed(0)} KB.`, ...f.notes]); } catch (e) { setNotes([e instanceof Error ? e.message : String(e)]); } };
  const row = (title: string, text: string, fn: () => ReturnType<typeof exportFile>, off = false) => <div className="card flex items-center gap-3 p-3"><div className="flex-1"><b>{title}</b><p className="text-[13px] text-muted">{text}</p></div><button type="button" disabled={off} className="btn btn-main" onClick={() => go(fn)}><Download size={16} />Save</button></div>;
  return <div className="grid gap-2">
    {row('Roblox place, .rbxl', 'What Roblox Studio saves. The best choice for publishing.', () => exportFile('rbxl'))}{row('Roblox place, .rbxlx', 'The same place as readable XML.', () => exportFile('rbxlx'))}{row('Selection as a model, .rbxm', editor.selection.length ? 'Only what is selected.' : 'Select something first.', exportSelection, !editor.selection.length)}{row('StudioR project, .studior', 'For moving the project to another device with StudioR.', () => exportFile('studior'))}
    {notes && <ul className="card p-3 text-[13px]" role="status">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
  </div>;
}
function Checkpoints({ onClose }: { onClose: () => void }) {
  useEditorVersion();
  const [list, setList] = useState<Checkpoint[]>([]), id = editor.projectId;
  const refresh = () => { if (id) void checkpoints.list(id).then(setList); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(refresh, [id]);
  const undo = editor.doc.history.slice(-12).reverse();
  return <div className="grid gap-3">
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void checkpoint(String(f.get('n') || 'Checkpoint')).then(refresh); e.currentTarget.reset(); }}><input name="n" className="field" placeholder="Name this checkpoint" aria-label="Checkpoint name" onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-main"><History size={16} />Save checkpoint</button></form>
    {list.map((c) => <div key={c.id} className="card flex items-center gap-2 p-2 pl-3"><div className="min-w-0 flex-1"><b className="block truncate">{c.label}</b><span className="text-[12px] text-muted">{ago(c.at)}{c.auto ? ' · automatic' : ''} · {(c.data.length / 1024).toFixed(0)} KB</span></div><button type="button" className="btn btn-line" onClick={() => void rollback(c.data).then(() => { editor.toast(`Back to “${c.label}”`, 'ok'); onClose(); })}><RotateCcw size={15} />Go back</button><button type="button" className="btn" aria-label={`Delete ${c.label}`} onClick={() => void checkpoints.remove(c.id).then(refresh)}><Trash2 size={15} /></button></div>)}
    {!list.length && <Empty>No checkpoints yet. One is saved by itself before AI changes and before publishing.</Empty>}
    {undo.length > 0 && <section><h3 className="label pb-1">Recent changes</h3><ol className="text-[13px]">{undo.map((t, i) => <li key={i} className="flex justify-between py-0.5"><span>{t.label}</span><span className="text-muted">{t.source === 'user' || t.source === 'typing' ? '' : t.source + ' · '}{ago(t.at)}</span></li>)}</ol></section>}
  </div>;
}
function Pictures() {
  const list = useAssets(), file = useRef<HTMLInputElement>(null);
  const put = (id: string) => { const n = editor.doc.get(editor.selection[0] ?? ''); if (!n) { editor.toast('Select a part first', 'bad'); return; } if (n.cls === 'Decal' || n.cls === 'Texture') editor.setProp(editor.doc.need(n.id).props.TextureContent ? 'TextureContent' : 'Texture', pv('ContentId', LOCAL + id), [n.id]); else editor.insert('Decal', n.id, { props: { Texture: pv('ContentId', LOCAL + id) } }); };
  return <div className="grid gap-3"><button type="button" className="btn btn-main justify-self-start" onClick={() => file.current?.click()}><Image size={16} />Add a picture</button><input ref={file} hidden type="file" accept="image/png,image/jpeg,image/bmp,image/webp" aria-label="Choose a picture" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && editor.projectId) void addAsset(editor.projectId, f).catch((x: Error) => editor.toast(x.message, 'bad')); }} />
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{list.map((a) => <figure key={a.id} className="card overflow-hidden"><img alt={a.name} src={imageUrl(LOCAL + a.id) ?? ''} className="aspect-square w-full object-contain" /><figcaption className="truncate px-2 pt-1 text-[12px]">{a.name}{a.robloxId ? <Check size={12} className="ml-1 inline text-good" /> : null}</figcaption><div className="flex"><button type="button" className="btn flex-1 text-[12px]" onClick={() => put(a.id)}>Put on part</button><button type="button" className="btn" aria-label={`Delete ${a.name}`} onClick={() => void removeAsset(a.id)}><Trash2 size={14} /></button></div></figure>)}</div>
    {!list.length && <Empty>Pictures you add show on parts straight away. Publishing uploads them to your Roblox account first.</Empty>}</div>;
}
export type Theme = 'system' | 'light' | 'dark';
export const theme = (): Theme => { try { return (localStorage.getItem('theme') as Theme | null) ?? 'system'; } catch { return 'system'; } };
export function applyTheme(t: Theme) { try { localStorage.setItem('theme', t); } catch { /* private mode */ } if (t === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }
function Settings() {
  const [t, setT] = useState<Theme>(theme);
  return <div className="grid gap-3"><div className="grid gap-1"><span className="label flex items-center gap-1"><Moon size={13} />Appearance</span><Segmented label="Appearance" value={t} onChange={(v) => { setT(v); applyTheme(v); }} options={[['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']]} /></div>
    <p className="text-[13px] text-muted">StudioR {__APP_VERSION__}, MIT licensed. An independent project, not affiliated with or endorsed by Roblox Corporation. On iPad, use Share, then Add to Home Screen, to run it full screen and keep projects safer from Safari’s clean-up.</p></div>;
}
