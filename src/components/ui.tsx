import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export function IconButton({ label, children, on, className = '', ...rest }: { label: string; children: ReactNode; on?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`btn px-2 ${className}`} aria-label={label} title={label} {...(on === undefined ? {} : { 'aria-pressed': on })} {...rest}>{children}</button>;
}
export function PanelHead({ title, children, onClose }: { title: ReactNode; children?: ReactNode; onClose?: () => void }) {
  return <div className="panel-head"><span className="min-w-0 flex-1 truncate">{title}</span>{children}{onClose && <IconButton label="Close" onClick={onClose}><X size={18} /></IconButton>}</div>;
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (v: T) => void; label: string }) {
  return <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-bg p-0.5 shadow-[inset_0_0_0_1px_var(--c-hair)]">
    {options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={`min-h-[calc(var(--tap)-6px)] flex-1 rounded-md px-2 text-[13px] font-medium ${v === value ? 'bg-raised text-ink shadow-sm' : 'text-muted'}`}>{text}</button>)}
  </div>;
}
/** A text field that applies on Enter or when left, and goes back on Escape. */
export function Commit({ value, onCommit, label, mono, className = '', numeric, placeholder }: { value: string; onCommit: (v: string) => void; label: string; mono?: boolean; className?: string; numeric?: boolean; placeholder?: string }) {
  const [text, setText] = useState(value);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(value); }, [value]);
  const done = () => { editing.current = false; if (text !== value) onCommit(text); setText(value); };
  return <input aria-label={label} className={`field ${mono ? 'font-mono text-[13px]' : ''} ${className}`} value={text} {...(placeholder ? { placeholder } : {})} {...(numeric ? { inputMode: 'decimal' as const } : {})} autoCapitalize="off" autoCorrect="off" spellCheck={false}
    onFocus={(e) => { editing.current = true; if (numeric) e.target.select(); }} onChange={(e) => setText(e.target.value)} onBlur={done}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(value); editing.current = false; e.currentTarget.blur(); } }} />;
}
export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('[data-autofocus],button,input,textarea')?.focus();
    return () => before?.focus?.();
  }, []);
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-3" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`card rise flex max-h-[92dvh] w-full flex-col ${wide ? 'max-w-3xl' : 'max-w-md'}`} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <PanelHead title={title} onClose={onClose} />
      <div className="scroll p-3">{children}</div>
    </div>
  </div>;
}
export const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-6 text-center text-muted">{children}</p>;
export function useMedia(q: string): boolean {
  const [on, set] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]);
  return on;
}
export function download(bytes: Uint8Array | string, name: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
export const ago = (t: number) => { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };
