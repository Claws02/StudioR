import { editor } from '@/editor/editor';
import { viewport } from '@/components/ViewportPane';
import { openAssets } from '@/components/assets';
import { SceneDoc } from '@/scene/doc';
import { exportModel, exportPlace, importModel, importPlace, type ImportReport, type PlaceFormat } from '@/scene/serialization';
import { prepareForRoblox, restoreTerrain } from '@/scene/serialization/prepare';
import { isA } from '@/scene/reflection';
import { addServices, newPlace } from '@/scene/template';
import { scriptsOf } from '@/scripting/project';
import { askToPersist, checkpoints, kv, newId, type ProjectInfo, projects, unpackDoc } from '@/storage/db';

/** Opening, saving and moving projects in and out of the app. */
let info: ProjectInfo | null = null;
let timer = 0, saving: Promise<void> | null = null, dirtySince = 0;
export let saveState: 'saved' | 'saving' | 'dirty' | 'failed' = 'saved';
const setState = (s: typeof saveState) => { saveState = s; editor.bump(); };

function thumb(): string | undefined {
  try {
    if (!viewport || editor.playing) return info?.thumb;
    viewport.frame();
    const c = document.createElement('canvas');
    c.width = 320; c.height = 200;
    const s = viewport.canvas, k = Math.max(c.width / s.width, c.height / s.height), w = s.width * k, h = s.height * k;
    c.getContext('2d')!.drawImage(s, (c.width - w) / 2, (c.height - h) / 2, w, h);
    return c.toDataURL('image/jpeg', 0.72);
  } catch { return info?.thumb; }
}
export async function saveNow(): Promise<void> {
  clearTimeout(timer);
  if (saving) { await saving; if (!dirtySince) return; }
  if (!info) return;
  dirtySince = 0;
  setState('saving');
  const t = thumb();
  let parts = 0;
  for (const n of editor.doc.all()) if (isA(n.cls, 'BasePart')) parts++;
  info = { ...info, name: editor.doc.meta.name, updated: Date.now(), parts, scripts: scriptsOf(editor.doc).length, ...(t ? { thumb: t } : {}) };
  saving = projects.save(info, editor.doc.toJSON()).then(() => setState(dirtySince ? 'dirty' : 'saved'), (e: Error) => { setState('failed'); editor.toast(`Not saved in this browser: ${e.message}. Export a copy to be safe.`, 'bad'); });
  await saving;
  saving = null;
}
export function watchForSaves() {
  const off = editor.onDoc((c) => { if (c.reset) return; dirtySince ||= Date.now(); if (saveState !== 'dirty') setState('dirty'); clearTimeout(timer); timer = window.setTimeout(() => void saveNow(), Date.now() - dirtySince > 8000 ? 0 : 1200); });
  const hide = () => { if (document.visibilityState === 'hidden' && dirtySince) void saveNow(); };
  document.addEventListener('visibilitychange', hide);
  return () => { off(); document.removeEventListener('visibilitychange', hide); };
}

async function show(doc: SceneDoc, p: ProjectInfo) {
  info = p;
  await openAssets(p.id).catch(() => {});
  editor.open(doc, p.id);
  dirtySince = 0;
  setState('saved');
  await kv.set('last', p.id).catch(() => {});
  setTimeout(() => editor.focusView([doc.service('Workspace')!.id], 42), 0);
  viewport?.setView('home');
}
export async function createProject(doc: SceneDoc): Promise<void> {
  const now = Date.now();
  const p: ProjectInfo = { id: newId(), name: doc.meta.name, created: now, updated: now, parts: 0, scripts: 0, bytes: 0 };
  await show(doc, p);
  await saveNow();
  void askToPersist();
}
export async function openProject(id: string) {
  if (dirtySince) await saveNow();
  const p = (await projects.list()).find((x) => x.id === id);
  if (!p) throw new Error('That project is no longer in this browser');
  const doc = new SceneDoc();
  doc.load(await projects.load(id));
  await show(doc, p);
}
/** Opens the last project, or starts a first one. */
export async function resume() {
  try {
    const last = await kv.get<string>('last'), all = await projects.list(), p = all.find((x) => x.id === last) ?? all[0];
    if (p) { await openProject(p.id); return; }
  } catch (e) { editor.toast(`Projects cannot be kept in this browser (${e instanceof Error ? e.message : String(e)}). Export your work before closing.`, 'bad'); editor.open(newPlace('My first game'), null); setState('failed'); return; }
  await createProject(newPlace('My first game'));
}

export interface Imported { report: ImportReport; terrain: boolean }
export async function importFile(file: File): Promise<Imported | null> {
  const bytes = new Uint8Array(await file.arrayBuffer()), name = file.name.replace(/\.(rbxlx?|rbxmx?|rbx|studior)$/i, '');
  if (/\.studior$/i.test(file.name)) { const doc = new SceneDoc(); doc.load(JSON.parse(new TextDecoder().decode(bytes))); await createProject(doc); return null; }
  if (/\.rbxmx?$/i.test(file.name)) {
    let out: Imported | null = null;
    editor.doc.transact(`Import ${name}`, () => { const { ids, report } = importModel(editor.doc, bytes, editor.targetParent()); editor.selection = ids; out = { report, terrain: false }; });
    editor.bump();
    editor.focusView(editor.selection);
    return out;
  }
  const doc = new SceneDoc(), report = importPlace(doc, bytes, name);
  const terrain = restoreTerrain(doc);
  addServices(doc);
  doc.load(doc.toJSON());
  await createProject(doc);
  return { report, terrain };
}
export function exportFile(format: PlaceFormat | 'studior'): { bytes: Uint8Array; name: string; type: string; notes: string[] } {
  const base = editor.doc.meta.name.replace(/[^\w\- ]+/g, '').trim() || 'game';
  if (format === 'studior') return { bytes: new TextEncoder().encode(JSON.stringify(editor.doc.toJSON())), name: `${base}.studior`, type: 'application/json', notes: [] };
  const { doc, notes } = prepareForRoblox(editor.doc), r = exportPlace(doc, format);
  return { bytes: r.bytes, name: `${base}.${format}`, type: r.mime, notes: [...notes, ...r.losses] };
}
export const exportSelection = () => { const r = exportModel(editor.doc, editor.selection, 'rbxl'); return { bytes: r.bytes, name: `${editor.doc.get(editor.selection[0]!)?.name ?? 'model'}.rbxm`, type: r.mime, notes: r.losses }; };

export async function checkpoint(label: string, auto = false) { if (info) { await checkpoints.add(info.id, label, editor.doc.toJSON(), auto); editor.bump(); } }
export async function rollback(data: Uint8Array) {
  await checkpoint('Before rolling back', true);
  const json = await unpackDoc(data);
  editor.doc.load(json);
  editor.selection = []; editor.openScripts = editor.openScripts.filter((id) => editor.doc.has(id)); editor.activeScript = editor.openScripts[0] ?? null;
  dirtySince = Date.now();
  await saveNow();
}
export const currentInfo = () => info;
