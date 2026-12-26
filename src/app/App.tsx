import { lazy, Suspense, useEffect, useState } from 'react';
import { AppWindow, Box, ChevronDown, CloudUpload, Code, FolderTree, Menu, Mountain, PersonStanding, Play, Plus, Redo2, SlidersHorizontal, Sparkles, Terminal, Undo2 } from 'lucide-react';
import { editor, type PanelName, useEditorVersion } from '@/editor/editor';
import { Explorer } from '@/components/Explorer';
import { Insert } from '@/components/Insert';
import { Output } from '@/components/Output';
import { type ProjectMenu as Menu_, ProjectMenu } from '@/components/ProjectMenu';
import { Properties } from '@/components/Properties';
import { TerrainPanel } from '@/components/TerrainPanel';
import { ViewportPane } from '@/components/ViewportPane';
import { IconButton, PanelHead, useMedia } from '@/components/ui';
import { offline } from './offline';
import { resume, saveNow, saveState, watchForSaves } from './project';
import { shortcuts } from './shortcuts';

const ScriptEditor = lazy(() => import('@/components/ScriptEditor').then((m) => ({ default: m.ScriptEditor })));
const PlayView = lazy(() => import('@/components/PlayView').then((m) => ({ default: m.PlayView })));
const Assistant = lazy(() => import('@/components/Assistant').then((m) => ({ default: m.Assistant })));
const Publish = lazy(() => import('@/components/Publish').then((m) => ({ default: m.Publish })));
const GuiStage = lazy(() => import('@/components/GuiStage').then((m) => ({ default: m.GuiStage })));
const AnimateBar = lazy(() => import('@/components/AnimateBar').then((m) => ({ default: m.AnimateBar })));
const Docs = lazy(() => import('@/components/Docs').then((m) => ({ default: m.Docs })));

const TITLES: Partial<Record<NonNullable<PanelName>, string>> = { explorer: 'Explorer', properties: 'Properties', insert: 'Insert', terrain: 'Terrain', output: 'Output', docs: 'API reference', ai: 'Assistant', publish: 'Publish' };
const SAVE = { saved: 'Saved on this device', saving: 'Saving…', dirty: 'Unsaved changes', failed: 'Not saved' };

function Panel({ name, play }: { name: NonNullable<PanelName>; play: () => void }) {
  return <Suspense fallback={<p className="p-4 text-muted">Loading…</p>}>
    {name === 'explorer' ? <Explorer onInsert={() => editor.set({ panel: 'insert' })} /> : name === 'properties' ? <Properties /> : name === 'insert' ? <Insert /> : name === 'terrain' ? <TerrainPanel /> : name === 'output' ? <Output /> : name === 'docs' ? <Docs /> : name === 'ai' ? <Assistant play={play} /> : null}
  </Suspense>;
}

export function App() {
  useEditorVersion();
  const wide = useMedia('(min-width: 1000px)');
  const [menu, setMenu] = useState<Parameters<typeof Menu_>[0]['tab'] | null>(null), [ready, setReady] = useState(false), [split, setSplit] = useState(true), [update, setUpdate] = useState<(() => void) | null>(null);
  useEffect(() => { offline((go) => setUpdate(() => go)); const off = watchForSaves(), keys = shortcuts(); void resume().then(() => setReady(true)); return () => { off(); keys(); }; }, []);
  const toast = editor.toastText;
  useEffect(() => { if (!toast) return; const t = setTimeout(() => { if (editor.toastText === toast) { editor.toastText = null; editor.bump(); } }, toast.kind === 'bad' ? 6000 : 2800); return () => clearTimeout(t); }, [toast]);
  const code = editor.openScripts.length > 0 && editor.activeScript !== null && split;
  const side: NonNullable<PanelName> = editor.panel && editor.panel !== 'explorer' ? editor.panel : 'properties';
  const go = (p: NonNullable<PanelName>) => editor.set({ panel: !wide && editor.panel === p ? null : p });
  const tab = (p: NonNullable<PanelName>, Icon: typeof Play, label: string) => <button key={p} type="button" className="btn relative flex-1 !flex-col !gap-0 !rounded-none !px-1 py-1 text-[11px]" aria-pressed={wide ? side === p : editor.panel === p} onClick={() => go(p)}><Icon size={19} />{label}</button>;
  const bad = editor.output.filter((l) => l.level === 'error').length;
  const play = async () => { await saveNow(); editor.output = []; editor.set({ playing: true }); };

  return <div className="flex h-full flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
    <header className="flex shrink-0 items-center gap-0.5 border-b border-line bg-surface px-1.5 py-1">
      <button type="button" className="btn min-w-0 !justify-start" onClick={() => setMenu('projects')} aria-haspopup="dialog"><Menu size={18} /><span className="min-w-0 text-left leading-tight"><b className="block max-w-44 truncate">{editor.doc.meta.name}</b><span className={`block text-[11px] ${saveState === 'failed' ? 'text-bad' : 'text-muted'}`}>{SAVE[saveState]}</span></span><ChevronDown size={14} className="shrink-0 text-muted" /></button>
      <IconButton label="Undo" disabled={!editor.doc.canUndo} onClick={() => editor.doc.undo()}><Undo2 size={19} /></IconButton>
      <IconButton label="Redo" disabled={!editor.doc.canRedo} onClick={() => editor.doc.redo()}><Redo2 size={19} /></IconButton>
      <span className="flex-1" />
      {update && <button type="button" className="btn btn-line" onClick={() => void saveNow().then(update)}>Update</button>}
      {editor.openScripts.length > 0 && <button type="button" className="btn" aria-pressed={code} onClick={() => setSplit(!split)}><Code size={18} /><span className="hidden sm:inline">Scripts</span></button>}
      <button type="button" className="btn" aria-label="Publish" onClick={() => editor.set({ publishing: true })}><CloudUpload size={18} /><span className="hidden sm:inline">Publish</span></button>
      <button type="button" className="btn btn-go" onClick={() => void play()} disabled={!ready}><Play size={17} fill="currentColor" />Play</button>
    </header>

    <main className="relative flex min-h-0 flex-1">
      {wide && <aside aria-label="Explorer" className="flex w-[250px] shrink-0 flex-col border-r border-line bg-surface"><PanelHead title="Explorer" /><Explorer onInsert={() => editor.set({ panel: 'insert' })} /></aside>}
      <div className="flex min-w-0 flex-1 flex-col lg:flex-row">
        <div className={`@container relative min-h-0 min-w-0 flex-1 ${code && !wide ? 'hidden' : ''}`}><ViewportPane hidden={editor.playing || editor.stage === 'gui' || (code && !wide)} />
          {editor.stage !== 'world' && <Suspense fallback={null}>{editor.stage === 'gui' ? <GuiStage /> : <AnimateBar />}</Suspense>}
          <div className="glass absolute top-2 left-1/2 z-10 flex -translate-x-1/2 p-1" role="tablist" aria-label="Editor">{([['world', Box, 'World'], ['gui', AppWindow, 'Interface'], ['animate', PersonStanding, 'Animate']] as const).map(([k, Icon, t]) => <button key={k} type="button" role="tab" aria-label={t} aria-selected={editor.stage === k} className="btn !px-2.5" aria-pressed={editor.stage === k} onClick={() => editor.setStage(k)}><Icon size={17} /><span className="hidden @xl:inline">{t}</span></button>)}</div>
        </div>
        {code && <div className="min-h-0 min-w-0 flex-[1.15] border-l border-line"><Suspense fallback={<p className="p-4 text-muted">Loading the code editor…</p>}><ScriptEditor onClose={() => setSplit(false)} /></Suspense></div>}
      </div>
      {wide ? <aside aria-label={TITLES[side]} className="flex w-[318px] shrink-0 flex-col border-l border-line bg-surface">
        <nav className="flex border-b border-line" aria-label="Panels">{tab('ai', Sparkles, 'Assistant')}{tab('properties', SlidersHorizontal, 'Properties')}{tab('insert', Plus, 'Insert')}{tab('terrain', Mountain, 'Terrain')}{tab('output', Terminal, bad ? `Output ${bad}` : 'Output')}</nav>
        <Panel name={side} play={() => void play()} />
      </aside> : editor.panel && <aside aria-label={TITLES[editor.panel]} className={`card rise absolute z-20 flex flex-col ${editor.panel === 'explorer' ? 'inset-y-2 left-2 w-[min(320px,82%)]' : 'right-2 bottom-2 max-h-[62%] min-h-[46%] w-[min(400px,calc(100%-16px))]'}`}><PanelHead title={TITLES[editor.panel]} onClose={() => editor.set({ panel: null })} /><Panel name={editor.panel} play={() => void play()} /></aside>}
    </main>
    {!wide && <nav className="flex shrink-0 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]" aria-label="Panels">{tab('ai', Sparkles, 'Assistant')}{tab('explorer', FolderTree, 'Explorer')}{tab('insert', Plus, 'Insert')}{tab('properties', SlidersHorizontal, 'Properties')}{tab('terrain', Mountain, 'Terrain')}{tab('output', Terminal, 'Output')}</nav>}

    {editor.playing && <Suspense fallback={null}><PlayView /></Suspense>}
    {editor.publishing && <Suspense fallback={null}><Publish onClose={() => editor.set({ publishing: false })} /></Suspense>}
    {menu && <ProjectMenu tab={menu} onClose={() => setMenu(null)} />}
    {toast && <div role="status" className={`glass rise fixed top-16 left-1/2 md:top-auto md:bottom-24 z-[60] max-w-[90%] -translate-x-1/2 px-4 py-2 ${toast.kind === 'bad' ? 'border-2 border-bad font-medium' : ''}`}>{toast.text}</div>}
  </div>;
}
