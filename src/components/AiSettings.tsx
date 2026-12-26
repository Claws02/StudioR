import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { loaded, loadModel } from '@/ai/providers/device';
import { AiError, type Connection, PRESETS, provider } from '@/ai/providers';
import { roleList, type RoleId } from '@/ai/roles';
import { type Assignment, studio, serverConnection, useStudio } from '@/ai/studio';
import { CloudError } from '@/roblox/client';
import { cloudSession } from '@/roblox/session';
import { newId } from '@/storage/db';
import { Commit, Dialog, Segmented } from './ui';

const say = (e: unknown) => (e instanceof AiError && e.hint ? `${e.message}. ${e.hint}` : e instanceof Error ? e.message : String(e));
/** Which AI, if any, and which model does which job. */
export function AiSettingsDialog({ onClose }: { onClose: () => void }) {
  useStudio();
  const s = studio.settings, [models, setModels] = useState<Record<string, string[]>>({}), [status, setStatus] = useState<Record<string, string>>({}), [more, setMore] = useState(false);
  const patch = (id: string, p: Partial<Connection>) => void studio.save({ connections: s.connections.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const test = async (c: Connection) => {
    setStatus((x) => ({ ...x, [c.id]: 'Asking…' }));
    try {
      const list = await provider(c, serverConnection()).models();
      setModels((x) => ({ ...x, [c.id]: list }));
      setStatus((x) => ({ ...x, [c.id]: list.length ? `Connected. ${list.length} models.` : 'Connected, but it has no models yet.' }));
      if (!s.main && list[0]) void studio.save({ main: { connection: c.id, model: list[0], mode: c.kind === 'device' ? 'text' : 'native' } });
    } catch (e) { setStatus((x) => ({ ...x, [c.id]: say(e) })); }
  };
  const add = (p: (typeof PRESETS)[number]) => { const c: Connection = { id: newId(), name: p.name, kind: p.kind, url: p.kind === 'server' ? 'openai' : p.url, context: 16384 }; void studio.save({ connections: [...s.connections, c] }); };
  const chooser = (label: string, a: Assignment | null | undefined, set: (a: Assignment | null) => void, empty: string) => <div className="flex gap-1.5"><select aria-label={`${label}: model`} className="field flex-1" value={a ? `${a.connection}\n${a.model}` : ''} onChange={(e) => { const [connection, model] = e.target.value.split('\n'); set(connection && model ? { connection, model, mode: a?.mode ?? 'native' } : null); }}>
    <option value="">{empty}</option>{a && !models[a.connection]?.includes(a.model) && <option value={`${a.connection}\n${a.model}`}>{a.model}</option>}{s.connections.map((c) => (models[c.id] ?? []).map((m) => <option key={c.id + m} value={`${c.id}\n${m}`}>{m} · {c.name}</option>))}</select></div>;
  return <Dialog title="AI settings" onClose={onClose} wide><div className="grid gap-4">
    <p className="text-[13px] text-muted">AI is optional. The editor, scripts, preview, export and “Make a game” all work without it. Free local models work best on a computer on your network; an iPad can only run small ones.</p>
    {s.connections.map((c) => <section key={c.id} className="card grid gap-2 p-3">
      <div className="flex items-center gap-2"><Commit label="Name" className="!w-44 font-semibold" value={c.name} onCommit={(v) => patch(c.id, { name: v })} /><span className="flex-1" /><button type="button" className="btn btn-line" onClick={() => void test(c)}>Test</button><button type="button" className="btn" aria-label={`Remove ${c.name}`} onClick={() => void studio.save({ connections: s.connections.filter((x) => x.id !== c.id), main: s.main?.connection === c.id ? null : s.main, roles: Object.fromEntries(Object.entries(s.roles).filter(([, a]) => a.connection !== c.id)) })}><Trash2 size={16} /></button></div>
      {c.kind === 'device' ? <Device c={c} done={() => void test(c)} say={(t) => setStatus((x) => ({ ...x, [c.id]: t }))} /> : c.kind === 'server' ? <label className="grid gap-1"><span className="label">Service name on your StudioR server</span><Commit label="Service name" mono value={c.url} onCommit={(v) => patch(c.id, { url: v.trim() })} /><ServerKey name={c.url} /></label> : <label className="grid gap-1"><span className="label">Address</span><Commit label="Address" mono value={c.url} onCommit={(v) => patch(c.id, { url: v.trim() })} /></label>}
      {status[c.id] && <p role="status" className="text-[13px]">{status[c.id]}</p>}
      <label className="grid gap-1"><span className="label">Memory for one conversation: {c.context.toLocaleString()} tokens</span><input type="range" min={4096} max={131072} step={4096} value={c.context} onChange={(e) => patch(c.id, { context: Number(e.target.value) })} className="accent-[var(--c-primary)]" /></label>
    </section>)}
    <section className="grid gap-2"><h3 className="font-semibold">Add a connection</h3><div className="grid gap-1.5 sm:grid-cols-2">{PRESETS.map((p) => <button key={p.name} type="button" className="btn btn-line !h-auto !items-start !justify-start !py-2 text-left !whitespace-normal" onClick={() => add(p)}><Plus size={16} className="mt-0.5 shrink-0" /><span>{p.name}<span className="block text-[12px] font-normal text-muted">{p.note}</span></span></button>)}</div>
      <p className="text-[12px] text-muted">StudioR never asks for an API key on this screen. A key typed into a web page can be read by anything that gets into that page, so keys stay on your own StudioR server.</p></section>
    {s.connections.length > 0 && <section className="grid gap-2"><h3 className="font-semibold">Models</h3><p className="text-[13px] text-muted">Press Test on a connection to list its models.</p>
      <span className="label">Main model</span>{chooser('Main', s.main, (a) => void studio.save({ main: a }), 'None')}
      {s.main && <Segmented label="How it uses tools" value={s.main.mode} onChange={(mode) => void studio.save({ main: { ...s.main!, mode } })} options={[['native', 'Built-in tool use'], ['text', 'Written in text']]} />}
      <button type="button" className="justify-self-start text-[13px] underline" aria-expanded={more} onClick={() => setMore(!more)}>A different model for some jobs</button>
      {more && roleList.map((r) => <div key={r.id} className="grid gap-1"><span className="label"><b className="text-ink">{r.name}</b> · {r.does}</span>{chooser(r.name, s.roles[r.id], (a) => { const roles = { ...s.roles }; if (a) roles[r.id as RoleId] = a; else delete roles[r.id as RoleId]; void studio.save({ roles }); }, 'Same as the main model')}</div>)}</section>}
    <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="size-5 accent-[var(--c-primary)]" checked={s.allowDeletes} onChange={(e) => void studio.save({ allowDeletes: e.target.checked })} />Let AI delete my own objects without asking. Publishing always asks.</label>
  </div></Dialog>;
}
/** Hands a service's key to the person's own server. The field empties as soon as it is sent. */
function ServerKey({ name }: { name: string }) {
  const [url, setUrl] = useState('https://api.openai.com/v1'), [key, setKey] = useState(''), [say_, setSay] = useState('');
  return <form className="grid gap-1.5 pt-1" onSubmit={(e) => { e.preventDefault(); const k = key; setKey(''); void cloudSession.client.saveAiService({ name, url, key: k }).then((r) => setSay(`Saved on your server, ${r.hint ?? ''}.`), (x: unknown) => setSay(x instanceof CloudError ? `${x.message}. ${x.hint}` : say(x))); }}><span className="label">Set it up on the server. Sign in under Publish first.</span><input className="field" type="url" aria-label="Service address" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><div className="flex gap-1.5"><input className="field" type="password" autoComplete="off" aria-label="Service key" placeholder="Key" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-line">Save on server</button></div>{say_ && <p role="status" className="text-[13px]">{say_}</p>}</form>;
}
function Device({ c, done, say: tell }: { c: Connection; done: () => void; say: (t: string) => void }) {
  const [busy, setBusy] = useState(0), [url, setUrl] = useState('');
  const go = async (from: File | string) => { setBusy(0.01); try { const r = await loadModel(from, Math.min(c.context, 8192), (x) => setBusy(Math.max(0.01, Math.min(0.99, x)))); tell(`${r.name} is loaded, on ${r.gpu ? 'the graphics chip' : `${r.threads} processor thread${r.threads === 1 ? '' : 's'}`}.`); done(); } catch (e) { tell(say(e)); } setBusy(0); };
  return <div className="grid gap-2 text-[13px]"><p className="text-muted">Uses llama.cpp inside this page. Pick a small model file (.gguf, about 1 to 2 GB, Q4). It has to be loaded again each time the app opens, and answers are slow on an iPad.</p>
    <label className="btn btn-line justify-self-start">{loaded ? 'Choose another model file' : 'Choose a model file'}<input type="file" hidden accept=".gguf" onChange={(e) => { const f = e.target.files?.[0]; if (f) void go(f); }} /></label>
    <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (/^https:\/\//.test(url)) void go(url); else tell('Use an https address that ends in .gguf'); }}><input className="field" aria-label="Model address" placeholder="or an https address of a .gguf file" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-line">Load</button></form>
    {busy > 0 && <progress className="w-full" value={busy} aria-label="Loading the model" />}</div>;
}
