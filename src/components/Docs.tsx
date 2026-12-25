import { useDeferredValue, useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { useEditorVersion } from '@/editor/editor';
import { docsTarget } from './docs-link';
import { Empty, IconButton } from './ui';

type Entry = [kind: string, name: string, summary: string, shard: string, members: string];
interface Member { k: string; n: string; t: string; s: string; d?: string; x?: string; r?: string }
interface Page { n: string; k: string; s: string; d?: string; b?: string; t?: string[]; x?: string[]; m: Member[] }
let index: Promise<{ entries: Entry[]; studio: string }> | null = null;
const shards = new Map<string, Promise<Record<string, Page>>>();
const get = async <T,>(p: string): Promise<T> => { const r = await fetch(new URL(p, document.baseURI)); if (!r.ok) throw new Error(`Reference file ${p}: ${r.status}`); return r.json() as Promise<T>; };
export const loadIndex = () => (index ??= get('reference/index.json'));
export async function loadPage(name: string, kind?: string): Promise<Page | null> {
  const e = (await loadIndex()).entries.find((x) => x[1] === name && (!kind || x[0] === kind));
  if (!e) return null;
  if (!shards.has(e[3])) shards.set(e[3], get(`reference/${e[3]}.json`));
  return (await shards.get(e[3])!)[`${e[0]}:${e[1]}`] ?? null;
}
const FOLDER: Record<string, string> = { class: 'classes', datatype: 'datatypes', enum: 'enums', library: 'libraries', global: 'globals' };

/** Roblox's API reference, offline, from its open documentation. */
export function Docs() {
  useEditorVersion();
  const [q, setQ] = useState(''), find = useDeferredValue(q.trim().toLowerCase());
  const [list, setList] = useState<Entry[]>([]), [studio, setStudio] = useState(''), [page, setPage] = useState<Page | null>(null), [trail, setTrail] = useState<string[]>([]), [err, setErr] = useState('');
  useEffect(() => { loadIndex().then((i) => { setList(i.entries); setStudio(i.studio); }, (e: Error) => setErr(e.message)); }, []);
  const open = (n: string, back = false) => { void loadPage(n).then((p) => { if (!p) { setErr(`There is no reference page for ${n}`); return; } setErr(''); if (page && !back) setTrail([...trail, page.n]); setPage(p); setQ(''); }, (e: Error) => setErr(e.message)); };
  const { page: want, member } = docsTarget;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (want && want !== page?.n) open(want.replace(/^Enum\.?/, '')); }, [want]);
  useEffect(() => { if (page && member) document.getElementById(`m-${member}`)?.scrollIntoView({ block: 'center' }); }, [page, member]);
  const hits = find ? list.flatMap((e) => { const own = e[1].toLowerCase(), ms = e[4].split(' ').filter((m) => m.toLowerCase().includes(find)); const score = own === find ? 0 : own.startsWith(find) ? 1 : own.includes(find) ? 2 : ms.some((m) => m.toLowerCase() === find) ? 3 : ms.length ? 4 : 9; return score < 9 ? [{ e, ms, score }] : []; }).sort((a, b) => a.score - b.score || a.e[1].length - b.e[1].length).slice(0, 60) : [];
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex gap-1 border-b border-line p-1.5">{page && !find && <IconButton label="Back" onClick={() => { const t = [...trail], p = t.pop(); setTrail(t); if (p) open(p, true); else setPage(null); }}><ArrowLeft size={18} /></IconButton>}<input className="field" type="search" placeholder="Search classes, members, enums" aria-label="Search the API reference" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></div>
    <div className="scroll min-h-0 flex-1 pb-20" data-select>
      {err && <p className="p-3 text-bad">{err}</p>}
      {find ? hits.map(({ e, ms }) => <button key={e[0] + e[1]} type="button" className="block w-full border-b border-line px-3 py-2 text-left hover:bg-ink/5" onClick={() => open(e[1])}><b>{e[1]}</b> <span className="text-[12px] text-muted">{e[0]}</span><span className="line-clamp-2 text-[13px] text-muted">{e[2]}</span>{ms.length > 0 && <span className="block truncate font-mono text-[12px]">{ms.slice(0, 6).join('  ')}</span>}</button>)
        : page ? <article className="px-3 py-2">
          <h2 className="text-xl font-semibold">{page.n}</h2><p className="text-[12px] text-muted">{page.k}{page.b && <> · inherits <button type="button" className="underline" onClick={() => open(page.b!)}>{page.b}</button></>}{page.t?.length ? ` · ${page.t.join(', ')}` : ''} · <a className="inline-flex items-center gap-1 underline" target="_blank" rel="noreferrer" href={`https://create.roblox.com/docs/reference/engine/${FOLDER[page.k] ?? 'classes'}/${page.n}`}>create.roblox.com<ExternalLink size={11} /></a></p>
          <Text t={page.s} />{page.d && page.d !== page.s && <Text t={page.d} />}{page.x?.map((x, i) => <pre key={i} className="card scroll my-2 p-2 font-mono text-[12px]">{x}</pre>)}
          {page.m.map((m) => <section key={m.k + m.n} id={`m-${m.n}`} className={`border-t border-line py-2 ${m.n === member ? 'bg-primary/15' : ''}`}><h3 className="font-mono text-[13px] break-words"><b>{m.n}</b><span className="text-muted">{m.k === 'property' ? ': ' : ''}{m.t}</span></h3><p className="text-[11px] tracking-wide text-muted uppercase">{m.k}{m.r ? ` · ${m.r}` : ''}</p><Text t={m.d || m.s} />{m.x && <pre className="card scroll my-1 p-2 font-mono text-[12px]">{m.x}</pre>}</section>)}
        </article> : <Empty>{list.length ? `${list.length} pages, offline.` : 'Loading…'} Start with Workspace, Players, RunService or TweenService.</Empty>}
      <p className="p-3 text-[11px] text-muted">Text © Roblox Corporation, from the Creator Documentation ({studio && `Studio ${studio}`}), CC BY 4.0. Shortened here.</p>
    </div>
  </div>;
}
const Text = ({ t }: { t: string }) => <>{t.split('\n\n').map((p, i) => <p key={i} className="my-1.5 text-[14px] whitespace-pre-line">{p.split(/(`[^`]+`)/).map((s, j) => (s.startsWith('`') ? <code key={j} className="rounded bg-raised px-1 font-mono text-[12px]">{s.slice(1, -1)}</code> : s.replace(/\*\*/g, '')))}</p>)}</>;
