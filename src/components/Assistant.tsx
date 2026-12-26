import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Camera, Check, ChevronRight, Circle, FileText, Gamepad2, LoaderCircle, Settings2, Square, Trash2, Undo2, X } from 'lucide-react';
import type { StepState } from '@/ai/generate';
import { roleList, ROLES, type RoleId } from '@/ai/roles';
import { type Entry, studio, toolTitle, useStudio } from '@/ai/studio';
import { editor, useEditorVersion } from '@/editor/editor';
import { AiSettingsDialog } from './AiSettings';
import { viewport } from './ViewportPane';
import { Dialog, IconButton } from './ui';

const IDEAS = ['A survival game on a tropical island with crafting, hunger, storms and hostile creatures', 'An obby in the sky with 12 stages', 'A coin collecting game in a snowy forest with speed and jump upgrades', 'A desert survival game at sunset, with no enemies'];

/** Talk to the specialists, or turn one sentence into a whole game. */
export function Assistant({ play }: { play: () => void }) {
  useEditorVersion();
  useStudio();
  const [text, setText] = useState(''), [mode, setMode] = useState<'game' | 'ask'>('game'), [role, setRole] = useState<RoleId | ''>(''), [settings, setSettings] = useState(false), [picture, setPicture] = useState(false), [doc, setDoc] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null), last = studio.log.at(-1);
  useEffect(() => { void studio.load(); }, [editor.projectId]);
  useEffect(() => { if (studio.connected) setMode('ask'); }, [studio.connected]);
  useEffect(() => { box.current?.scrollTo({ top: 1e9 }); }, [studio.log.length, last?.text, last?.steps, last?.tools.length, studio.question]);
  const send = () => {
    const t = text.trim();
    if (!t || studio.working) return;
    setText('');
    if (mode === 'game') void studio.generate(t);
    else { let shot: string[] | undefined; if (picture && viewport) { viewport.frame(); shot = [viewport.canvas.toDataURL('image/jpeg', 0.8)]; } void studio.send(t, role || undefined, shot); }
  };
  const q = studio.question;
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex items-center gap-1 border-b border-line px-2 py-1 text-[12px] text-muted">
      <button type="button" className="btn min-w-0 flex-1 !justify-start text-[12px]" onClick={() => setSettings(true)}><i className={`size-2 shrink-0 rounded-full ${studio.connected ? 'bg-good' : 'bg-line'}`} /><span className="truncate">{studio.connected ? studio.settings.main?.model ?? 'Connected' : 'No AI model, built-in tools only'}</span></button>
      {studio.log.length > 0 && <IconButton label="Clear the conversation" onClick={() => studio.clear()}><Trash2 size={16} /></IconButton>}
      <IconButton label="AI settings" onClick={() => setSettings(true)}><Settings2 size={17} /></IconButton>
    </div>
    <div ref={box} className="scroll min-h-0 flex-1 space-y-3 p-3" role="log" aria-label="Conversation">
      {!studio.log.length && <div className="space-y-2">
        <h3 className="text-[15px] font-semibold">What do you want to make?</h3>
        <p className="text-[13px] text-muted">Describe a game and it is planned, built, scripted and tested on this device. This works with no AI model.</p>
        {IDEAS.map((i) => <button key={i} type="button" className="btn btn-line w-full !justify-start !py-2 text-left text-[13px] !font-normal !whitespace-normal" onClick={() => { setMode('game'); setText(i); }}>{i}</button>)}
      </div>}
      {studio.log.map((e) => <Item key={e.id} e={e} play={play} read={setDoc} />)}
    </div>
    {q && <div className="border-t border-line bg-raised p-3" role="alertdialog" aria-label={q.title}><b>{q.title}?</b><p className="pt-0.5 pb-2 text-[13px] text-muted">{q.detail}</p><div className="flex gap-2"><button type="button" className="btn btn-main flex-1" onClick={() => q.answer(true)}>Allow</button><button type="button" className="btn btn-line flex-1" onClick={() => q.answer(false)}>Don’t</button></div></div>}
    <form className="border-t border-line p-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div className="mb-1.5 flex items-center gap-1 text-[12px]">
        <button type="button" className="btn !min-h-8 flex-1 text-[12px]" aria-pressed={mode === 'game'} onClick={() => setMode('game')}><Gamepad2 size={15} />Make a game</button>
        <button type="button" className="btn !min-h-8 flex-1 text-[12px]" aria-pressed={mode === 'ask'} onClick={() => setMode('ask')}>Change this one</button>
      </div>
      {mode === 'ask' && <div className="mb-1.5 flex gap-1"><select aria-label="Who does it" className="field !min-h-8 flex-1 text-[13px]" value={role} onChange={(e) => setRole(e.target.value as RoleId | '')}><option value="">Pick the specialist for me</option>{roleList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select><button type="button" className="btn !min-h-8" aria-pressed={picture} title="Send a picture of the view, for models that can see" aria-label="Send a picture of the view" onClick={() => setPicture(!picture)}><Camera size={16} /></button></div>}
      <div className="flex items-end gap-1.5">
        <textarea aria-label={mode === 'game' ? 'Describe your game' : 'Ask for a change'} rows={2} className="field max-h-40 flex-1 resize-none" placeholder={mode === 'game' ? 'Describe your game' : 'Ask for a change or a fix'} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        {studio.working ? <button type="button" className="btn btn-line" aria-label="Stop" onClick={() => studio.stop()}><Square size={16} fill="currentColor" /></button> : <button type="submit" className="btn btn-main" aria-label="Send" disabled={!text.trim()}><ArrowUp size={18} /></button>}
      </div>
    </form>
    {settings && <AiSettingsDialog onClose={() => setSettings(false)} />}
    {doc !== null && <Dialog title="Design document" onClose={() => setDoc(null)} wide><Markdown text={doc} /></Dialog>}
  </div>;
}

const ICON = { waiting: <Circle size={14} className="text-muted" />, working: <LoaderCircle size={14} className="animate-spin text-primary" />, done: <Check size={14} className="text-good" />, failed: <X size={14} className="text-bad" />, skipped: <Circle size={14} className="text-muted" /> };
function Steps({ steps }: { steps: StepState[] }) {
  return <ol className="space-y-1 text-[13px]">{steps.map((s, i) => <li key={i} className={`flex gap-2 ${s.state === 'waiting' && !s.note ? 'text-muted' : ''}`}><span className="mt-0.5 shrink-0" aria-label={s.state}>{ICON[s.state]}</span><span className="min-w-0"><span>{s.title}</span>{s.note && <span className="block text-[12px] text-muted">{s.note}</span>}</span></li>)}</ol>;
}
function Item({ e, play, read }: { e: Entry; play: () => void; read: (t: string) => void }) {
  const [open, setOpen] = useState(false);
  if (e.who === 'you') return <p className="ml-8 rounded-xl rounded-br-sm bg-raised px-3 py-2 whitespace-pre-wrap" data-select>{e.text}</p>;
  if (e.who === 'note') return <p className="text-[13px] text-muted">{e.text}</p>;
  const bad = e.tools.filter((t) => !t.result.ok).length;
  return <div className="space-y-2">
    {e.role && !e.steps && <span className="text-[12px] font-medium text-muted">{ROLES[e.role].name}</span>}
    {e.steps && <Steps steps={e.steps} />}
    {e.tools.length > 0 && <div><button type="button" aria-expanded={open} className="flex items-center gap-1 text-[12px] text-muted" onClick={() => setOpen(!open)}><ChevronRight size={13} className={open ? 'rotate-90' : ''} />{e.tools.length} actions{bad ? `, ${bad} corrected or refused` : ''}</button>
      {open && <ul className="mt-1 space-y-0.5 border-l-2 border-line pl-2 font-mono text-[11.5px]">{e.tools.map((t, i) => <li key={i} className={t.result.ok ? '' : 'text-warn'}>{toolTitle(t.tool)}{t.result.ok ? '' : `: ${t.result.error?.message}`}</li>)}</ul>}</div>}
    {e.text && <div data-select><Markdown text={e.text} /></div>}
    {e.error && <div className="rounded-lg border border-bad p-2 text-[13px]" role="alert"><b>{e.error.text}</b>{e.error.hint && <p className="text-muted">{e.error.hint}</p>}</div>}
    {e.report && <p className="text-[12px] text-muted">Tested in StudioR’s preview only. Roblox itself has not run it yet.</p>}
    {(e.report || e.undo) && <div className="flex flex-wrap gap-1.5">{e.report && <><button type="button" className="btn btn-go !min-h-9" onClick={play}>Play it</button><button type="button" className="btn btn-line !min-h-9" onClick={() => read(e.report!.document)}><FileText size={15} />Design</button></>}{e.undo ? <button type="button" className="btn btn-line !min-h-9" onClick={() => studio.undo(e)}><Undo2 size={15} />Undo</button> : null}</div>}
  </div>;
}
/** Just enough formatting for model answers and design documents. Text only, so nothing in it can run. */
export function Markdown({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((p, i) => (p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith('`') ? <code key={i} className="rounded bg-raised px-1 font-mono text-[12px]">{p.slice(1, -1)}</code> : p));
  return <div className="space-y-1.5 text-[14px] leading-relaxed">{text.split(/(```[\s\S]*?(?:```|$))/).flatMap((block, b) => (block.startsWith('```') ? [<pre key={b} className="scroll rounded-lg bg-bg p-2 font-mono text-[12px]">{block.replace(/^```\w*\n?|```$/g, '')}</pre>] : block.split('\n').filter((l) => l.trim()).map((l, i) => {
    const h = /^(#{1,4})\s+(.*)/.exec(l), li = /^\s*(?:[-*]|(\d+)\.)\s+(.*)/.exec(l);
    return h ? <h4 key={`${b}-${i}`} className={`pt-1.5 font-semibold ${h[1]!.length === 1 ? 'text-lg' : ''}`}>{inline(h[2]!)}</h4> : li ? <p key={`${b}-${i}`} className="flex gap-2 pl-1"><span className="text-muted">{li[1] ? `${li[1]}.` : '•'}</span><span>{inline(li[2]!)}</span></p> : <p key={`${b}-${i}`}>{inline(l)}</p>;
  })))}</div>;
}
