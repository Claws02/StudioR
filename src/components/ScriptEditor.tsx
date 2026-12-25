import { KIND_WORDS, scriptKind } from '@/scripting/kind';
import { useEffect, useRef, useState } from 'react';
import { autocompletion, closeBrackets, closeBracketsKeymap, type Completion, completionKeymap, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, toggleComment, undo } from '@codemirror/commands';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from '@codemirror/language';
import { lintGutter, lintKeymap, type Diagnostic as CmDiag, setDiagnostics } from '@codemirror/lint';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, hoverTooltip, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { BookOpen, Indent, MessageSquareCode, Redo2, Search, Undo2, WandSparkles, X } from 'lucide-react';
import { editor, useEditorVersion } from '@/editor/editor';
import { pv } from '@/scene/values/types';
import { checker } from '@/scripting/checker';
import type { Diagnostic } from '@/scripting/engine';
import { formatLuau } from '@/scripting/format';
import { luauLanguage } from '@/scripting/language';
import { moduleName, runsOn, sourceOf } from '@/scripting/project';
import { showDocs } from './docs-link';
import { target } from './goto';
import { ClassIcon } from './icons';
import { IconButton } from './ui';

const states = new Map<string, EditorState>();

const theme = EditorView.theme({
  '&': { background: 'var(--c-bg)', color: 'var(--c-text)' }, '.cm-content': { caretColor: 'var(--c-primary)', paddingBottom: '40vh' }, '.cm-cursor': { borderLeftColor: 'var(--c-primary)', borderLeftWidth: '2px' },
  '.cm-gutters': { background: 'var(--c-bg)', color: 'var(--c-text-muted)', border: '0' }, '.cm-activeLine, .cm-activeLineGutter': { background: 'color-mix(in srgb, var(--c-text) 5%, transparent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': { background: 'color-mix(in srgb, var(--c-primary) 32%, transparent) !important' }, '.cm-tooltip': { background: 'var(--c-surface)', border: '1px solid var(--c-border)', borderRadius: '8px', color: 'var(--c-text)', overflow: 'hidden' },
  '.cm-tooltip-autocomplete ul li': { padding: '5px 8px !important' }, '.cm-tooltip-autocomplete ul li[aria-selected]': { background: 'var(--c-primary) !important', color: 'var(--c-on-primary) !important' }, '.cm-panels': { background: 'var(--c-surface)', color: 'var(--c-text)' }, '.cm-completionDetail': { opacity: '0.7', fontStyle: 'normal', marginLeft: '12px' },
  '.cm-textfield': { background: 'var(--c-bg)', border: '1px solid var(--c-border)', borderRadius: '6px', padding: '5px' }, '.cm-button': { background: 'var(--c-surface-2)', border: '0', borderRadius: '6px', color: 'inherit', padding: '5px 9px' }, '.cm-foldPlaceholder': { background: 'var(--c-surface-2)', border: '0', color: 'inherit' },
});

function toCm(state: EditorState, d: Diagnostic): CmDiag {
  const at = (l: number, c: number) => { const line = state.doc.line(Math.min(l + 1, state.doc.lines)); return Math.min(line.from + c, line.to); };
  const from = at(d.l0, d.c0), to = Math.max(at(d.l1, d.c1), from);
  return { from, to: to === from ? Math.min(from + 1, state.doc.length) : to, severity: d.severity, message: d.message, source: d.code };
}
async function complete(cx: CompletionContext) {
  const word = cx.matchBefore(/\w*/), id = editor.activeScript;
  if (!id || (!cx.explicit && word && word.from === word.to && !/[.:"']$/.test(cx.state.sliceDoc(Math.max(0, cx.pos - 1), cx.pos)))) return null;
  editor.doc.transact('Type', () => editor.doc.setProp(id, 'Source', pv('ProtectedString', cx.state.doc.toString())), 'typing');
  await checker.sync(editor.doc);
  const line = cx.state.doc.lineAt(cx.pos), list = await checker.complete(moduleName(editor.doc, id), line.number - 1, cx.pos - line.from);
  if (cx.aborted || !list.length) return null;
  const options: Completion[] = list.map((c) => ({ label: c.label, type: c.kind, ...(c.type ? { detail: c.type.length > 60 ? c.type.slice(0, 57) + '…' : c.type } : {}), boost: c.deprecated ? -50 : c.kind === 'keyword' ? -5 : c.kind === 'property' || c.kind === 'method' ? 5 : 0, ...(c.insert ? { apply: c.insert } : {}) }));
  return { from: word?.from ?? cx.pos, options, validFor: /^\w*$/ };
}
const hover = hoverTooltip(async (view, at) => {
  const id = editor.activeScript;
  if (!id) return null;
  const line = view.state.doc.lineAt(at);
  await checker.sync(editor.doc);
  const h = await checker.hover(moduleName(editor.doc, id), line.number - 1, at - line.from).catch(() => null);
  if (!h) return null;
  return { pos: at, above: true, create: () => {
    const dom = document.createElement('div');
    dom.style.cssText = 'padding:7px 10px;max-width:440px;font:13px var(--font-mono);white-space:pre-wrap';
    dom.textContent = `${h.owner ? h.owner + '.' : ''}${h.label ? h.label + ': ' : ''}${h.type}`;
    if (h.owner || /^[A-Z]\w+$/.test(h.type)) { const b = document.createElement('button'); b.textContent = 'Open reference'; b.style.cssText = 'display:block;margin-top:5px;color:var(--c-primary);text-decoration:underline;font:12px var(--font-sans)'; b.onclick = () => showDocs(h.owner || h.type, h.owner ? h.label : undefined); dom.appendChild(b); }
    return { dom };
  } };
});

/** Luau code with Roblox's own type checker behind it. */
export function ScriptEditor({ onClose }: { onClose?: () => void }) {
  useEditorVersion();
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null);
  const [problems, setProblems] = useState<Diagnostic[]>([]), [status, setStatus] = useState('');
  const id = editor.activeScript, node = id ? editor.doc.get(id) : undefined;

  useEffect(() => {
    if (!host.current || !id || !editor.doc.has(id)) return;
    let timer = 0, alive = true;
    const check = async () => {
      setStatus('Checking…');
      try {
        await checker.sync(editor.doc);
        const list = await checker.check(moduleName(editor.doc, id));
        if (!alive || !view.current) return;
        setProblems(list); setStatus('');
        view.current.dispatch(setDiagnostics(view.current.state, list.map((d) => toCm(view.current!.state, d))));
      } catch (e) { if (alive) setStatus(e instanceof Error ? e.message : String(e)); }
    };
    const save = () => {
      const text = view.current?.state.doc.toString();
      if (text === undefined || !editor.doc.has(id) || text === sourceOf(editor.doc, id)) return;
      const d = editor.doc.undoDepth, prev = editor.doc.history[d - 1], again = prev?.source === 'typing' && Date.now() - prev.at < 60_000;
      editor.doc.transact('Edit script', () => editor.doc.setProp(id, 'Source', pv('ProtectedString', text)), 'typing');
      if (again) editor.doc.mergeLast(d - 1);
    };
    const src = sourceOf(editor.doc, id), old = states.get(id);
    const state = old && old.doc.toString() === src ? old : EditorState.create({
      doc: src,
      extensions: [
        lineNumbers(), foldGutter(), highlightActiveLine(), highlightActiveLineGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(), highlightSelectionMatches(), search({ top: true }), lintGutter(), indentUnit.of('\t'), EditorState.tabSize.of(4),
        autocompletion({ override: [complete], activateOnTypingDelay: 120, maxRenderedOptions: 60 }), hover, luauLanguage(), theme, placeholder('-- Luau'),
        EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Script source' }),
        keymap.of([...closeBracketsKeymap, ...completionKeymap, indentWithTab, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...lintKeymap]),
      ],
    });
    const v = new EditorView({ state, parent: host.current, dispatchTransactions: (trs) => { v.update(trs); if (trs.some((t) => t.docChanged)) { clearTimeout(timer); timer = window.setTimeout(() => { save(); void check(); }, 350); } } });
    view.current = v;
    void check();
    if (target.id === id) { const l = v.state.doc.line(Math.max(1, Math.min(target.line, v.state.doc.lines))); v.dispatch({ selection: { anchor: l.from, head: l.to }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); target.id = ''; }
    // Another panel, an undo or an agent may change the source while it is open.
    const off = editor.onDoc((c) => { if (!c.touched.has(id) && !c.reset) return; const now = sourceOf(editor.doc, id), mine = v.state.doc.toString(); if (now !== mine && editor.doc.history[editor.doc.undoDepth - 1]?.source !== 'typing') { v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: now } }); clearTimeout(timer); void check(); } });
    return () => { alive = false; clearTimeout(timer); save(); off(); states.set(id, v.state); v.destroy(); view.current = null; };
  }, [id]);

  if (!node || !id) return null;
  const act = (fn: (v: EditorView) => unknown) => () => { const v = view.current; if (v) { fn(v); v.focus(); } };
  const insert = (text: string) => act((v) => v.dispatch(v.state.replaceSelection(text)));
  const errors = problems.filter((p) => p.severity === 'error').length;
  const runs = runsOn(node.cls), kind = scriptKind(sourceOf(editor.doc, id));
  return <section aria-label="Script editor" className="flex h-full min-h-0 flex-col bg-bg">
    <div className="scroll flex shrink-0 items-stretch border-b border-line bg-surface" role="tablist">
      {editor.openScripts.map((s) => { const n = editor.doc.get(s); return n && <div key={s} className={`flex shrink-0 items-center border-r border-line ${s === id ? 'bg-bg shadow-[inset_0_2px_0_var(--c-primary)]' : ''}`}>
        <button type="button" role="tab" aria-selected={s === id} className="flex min-h-[var(--tap)] items-center gap-1.5 pl-3 text-[13px]" onClick={() => editor.openScript(s)}><ClassIcon cls={n.cls} size={14} />{n.name}</button>
        <button type="button" aria-label={`Close ${n.name}`} className="grid min-h-[var(--tap)] w-8 place-items-center text-muted" onClick={() => editor.closeScript(s)}><X size={14} /></button></div>; })}
      <span className="flex-1" />{onClose && <IconButton label="Close scripts" onClick={onClose}><X size={18} /></IconButton>}
    </div>
    <div className="scroll flex shrink-0 items-center gap-0.5 border-b border-line px-1">
      <IconButton label="Undo typing" onClick={act(undo)}><Undo2 size={17} /></IconButton><IconButton label="Redo typing" onClick={act(redo)}><Redo2 size={17} /></IconButton>
      <IconButton label="Format" onClick={async () => { const v = view.current; if (!v) return; try { const out = await formatLuau(v.state.doc.toString()); if (out !== v.state.doc.toString()) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: out } }); editor.toast('Formatted', 'ok'); } catch (e) { editor.toast(`Fix the syntax error first. ${String(e instanceof Error ? e.message : e).split('\n')[0]}`, 'bad'); } }}><WandSparkles size={17} /></IconButton>
      <IconButton label="Comment lines" onClick={act(toggleComment)}><MessageSquareCode size={17} /></IconButton><IconButton label="Find" onClick={() => { if (view.current) openSearchPanel(view.current); }}><Search size={17} /></IconButton><IconButton label="API reference" onClick={() => showDocs()}><BookOpen size={17} /></IconButton>
      <span className="ml-auto shrink-0 px-2 text-[12px] text-muted">{runs === 'server' ? 'Runs on the server' : runs === 'client' ? 'Runs on each player’s device' : 'Shared code'} · <button type="button" className="underline decoration-dotted" onClick={() => editor.toast(`${KIND_WORDS[kind.kind]}${kind.needs.length ? `: ${kind.needs.join(', ')}` : ''}`, 'info')}>{kind.kind === 'luau' ? 'plain Luau' : kind.kind === 'emulated' ? 'emulated here' : 'needs Roblox'}</button></span>
    </div>
    <div ref={host} className="min-h-0 flex-1 overflow-hidden" />
    {/* Characters that are slow to reach on the iPad's on-screen keyboard. */}
    <div className="scroll hidden shrink-0 border-t border-line bg-surface pointer-coarse:flex" aria-label="Symbols">
      <IconButton label="Tab" onClick={insert('\t')}><Indent size={16} /></IconButton>{['=', '.', ':', '(', ')', '"', '{', '}', '[', ']', '#', ',', '_', '+', '-', '*', '<', '>', '~='].map((c) => <button key={c} type="button" className="btn !min-w-10 font-mono" onPointerDown={(e) => e.preventDefault()} onClick={insert(c)}>{c}</button>)}
    </div>
    <div className="scroll max-h-28 shrink-0 border-t border-line bg-surface text-[13px]" role="status">
      {status ? <p className="px-3 py-1.5 text-muted">{status}</p> : problems.length === 0 ? <p className="px-3 py-1.5 text-muted">No problems found by Roblox’s type checker.</p>
        : problems.slice(0, 40).map((p, i) => <button key={i} type="button" className="flex w-full gap-2 px-3 py-1.5 text-left hover:bg-ink/5" onClick={act((v) => { const l = v.state.doc.line(Math.min(p.l0 + 1, v.state.doc.lines)); v.dispatch({ selection: { anchor: Math.min(l.from + p.c0, l.to) }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); })}><b className={p.severity === 'error' ? 'text-bad' : 'text-warn'}>{p.severity === 'error' ? '✕' : '!'} {p.l0 + 1}</b><span>{p.message}</span></button>)}
      {errors > 40 && <p className="px-3 pb-2 text-muted">and {errors - 40} more</p>}
    </div>
  </section>;
}
