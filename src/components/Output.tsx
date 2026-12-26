import { useEffect, useRef, useState } from 'react';
import { ListX } from 'lucide-react';
import { editor, useEditorVersion } from '@/editor/editor';
import { goToLine } from './goto';
import { IconButton, PanelHead } from './ui';

const TONE = { print: 'text-ink', warn: 'text-warn', error: 'text-bad', info: 'text-muted' } as const;
const MARK = { print: '', warn: '! ', error: '✕ ', info: 'i ' } as const;
/** What scripts print. Tapping an error opens the script at that line. */
export function Output({ onClose, run }: { onClose?: () => void; run?: (code: string, side: 'server' | 'client') => string }) {
  const v = useEditorVersion(), box = useRef<HTMLDivElement>(null), stick = useRef(true);
  const [code, setCode] = useState(''), [side, setSide] = useState<'server' | 'client'>('server'), [only, setOnly] = useState<'all' | 'error'>('all');
  useEffect(() => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [v]);
  const lines = editor.output.filter((l) => only === 'all' || l.level === 'error' || l.level === 'warn');
  const open = (text: string) => { const m = /([\w. ]+):(\d+):/.exec(text), n = m && editor.doc.find(m[1]!); if (m && n) { editor.set({ playing: false }); goToLine(n.id, Number(m[2])); } };
  return <div className="flex min-h-0 flex-1 flex-col">
    <PanelHead title="Output" {...(onClose ? { onClose } : {})}><button type="button" className="btn text-[12px]" aria-pressed={only === 'error'} onClick={() => setOnly(only === 'all' ? 'error' : 'all')}>Problems only</button><IconButton label="Clear output" onClick={() => { editor.output = []; editor.bump(); }}><ListX size={17} /></IconButton></PanelHead>
    <div ref={box} data-select role="log" className="scroll min-h-0 flex-1 py-1 font-mono text-[12.5px]" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30; }}>
      {lines.slice(-400).map((l, i) => <button key={i} type="button" className={`block w-full px-3 py-0.5 text-left break-words whitespace-pre-wrap select-text ${TONE[l.level]}`} onClick={() => { if (l.level === 'error') open(l.text); }}>{MARK[l.level]}{l.text}<span className="ml-2 text-[11px] text-muted">{l.from}</span></button>)}
      {!lines.length && <p className="px-3 py-4 font-sans text-muted">Nothing yet. Press Play and whatever scripts print shows here.</p>}
    </div>
    {run && <form className="flex gap-1 border-t border-line p-1.5" onSubmit={(e) => { e.preventDefault(); if (!code.trim()) return; editor.log({ level: 'info', text: '> ' + code, from: side }); const r = run(code, side); if (r) editor.log({ level: r.startsWith('error:') ? 'error' : 'print', text: r, from: side }); setCode(''); }}>
      <select aria-label="Run on" className="field !w-24" value={side} onChange={(e) => setSide(e.target.value as 'server')}><option value="server">Server</option><option value="client">Client</option></select>
      <input className="field font-mono" aria-label="Run a line of Luau" placeholder="Run a line of Luau" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.stopPropagation()} autoCapitalize="off" autoCorrect="off" spellCheck={false} /><button type="submit" className="btn btn-line">Run</button></form>}
  </div>;
}
