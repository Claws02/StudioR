import { useEffect, useState } from 'react';
import { Check, Circle, CloudUpload, Download, ExternalLink, LoaderCircle, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { compatibility } from '@/ai/report';
import { exportFile } from '@/app/project';
import { editor } from '@/editor/editor';
import { lacking, type Version } from '@/roblox/client';
import { KEY_SETS, type KeySet, keyPageLink } from '@/roblox/operations';
import { cloudSession as cloud, useCloud } from '@/roblox/session';
import { Dialog, download, Segmented } from './ui';

const GUIDE = 'https://github.com/Claws02/StudioR/blob/main/docs/roblox/publishing.md';
const Out = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">{children}<ExternalLink size={12} /></a>;
/** From this device to Roblox: connect once, pick a place, then publish on an explicit yes. */
export function Publish({ onClose }: { onClose: () => void }) {
  useCloud();
  useEffect(() => { void cloud.open(); }, []);
  const c = cloud;
  return <Dialog title="Publish to Roblox" onClose={onClose} wide><div className="grid gap-4">
    {c.stage === 'checking' && <p className="flex items-center gap-2 text-muted"><LoaderCircle size={16} className="animate-spin" />Looking for your StudioR server…</p>}
    {c.stage === 'no-server' && <NoServer />}
    {c.stage === 'locked' && <Unlock />}
    {c.stage === 'no-key' && <Connect />}
    {c.stage === 'ready' && <Ready />}
    {c.busy && c.stage !== 'checking' && !c.steps.some((s) => s.state === 'working') && <p role="status" className="flex items-center gap-2 text-[13px] text-muted"><LoaderCircle size={15} className="animate-spin" />{c.busy}…</p>}
    {c.error && <div role="alert" className="rounded-lg border border-bad p-3 text-[14px]"><b>{c.error.text}</b>{c.error.hint && <p className="text-[13px] text-muted">{c.error.hint}</p>}</div>}
  </div></Dialog>;
}
function save() { const f = exportFile('rbxl'); download(f.bytes, f.name, f.type); editor.toast(`Saved ${f.name}`, 'ok'); }
function NoServer() {
  const [url, setUrl] = useState(cloud.client.url);
  return <><p>Roblox needs a secret key to accept a game. A web page is not a safe place for one, so StudioR sends it through a small server that only you use.</p>
    <section className="card grid gap-2 p-3"><h3 className="font-semibold">I have a StudioR server</h3><form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void cloud.useServer(url); }}><input className="field" type="url" aria-label="Server address" placeholder="https://studior.example.workers.dev" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-main">Connect</button></form></section>
    <section className="card grid gap-2 p-3"><h3 className="font-semibold">I do not have one yet</h3><ul className="list-disc space-y-1 pl-5 text-[14px]"><li><b>From an iPad, free:</b> put it on Cloudflare’s free plan, all in Safari.</li><li><b>With a GitHub account:</b> upload the place file to a private repository, and GitHub publishes it with a key only it can read.</li><li><b>With any computer:</b> run one command, then open StudioR from that computer’s address.</li></ul><p className="text-[13px]"><Out href={GUIDE}>Step by step guide</Out></p></section>
    <section className="card flex items-center gap-3 p-3"><div className="flex-1"><b>Just the file</b><p className="text-[13px] text-muted">A real Roblox place file, for any of the ways above.</p></div><button type="button" className="btn btn-line" onClick={save}><Download size={16} />Save .rbxl</button></section></>;
}
function Unlock() {
  const [code, setCode] = useState('');
  return <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); void cloud.signIn(code.trim()); }}><p>Your StudioR server is here. Enter the passcode it showed when it started.</p><div className="flex gap-2"><input className="field" type="password" autoComplete="current-password" aria-label="Server passcode" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-main" disabled={!code.trim()}>Open</button></div><button type="button" className="justify-self-start text-[13px] text-muted underline" onClick={() => void cloud.useServer('')}>Use the server this page came from</button></form>;
}
function Connect() {
  const [sets, setSets] = useState<KeySet[]>(['publish', 'assets', 'check']), [key, setKey] = useState('');
  return <ol className="grid gap-4">
    <li className="grid gap-2"><h3 className="font-semibold">1. Choose what StudioR may do</h3>{(Object.keys(KEY_SETS) as KeySet[]).map((k) => <label key={k} className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-[var(--c-primary)]" checked={sets.includes(k)} disabled={k === 'publish'} onChange={() => setSets(sets.includes(k) ? sets.filter((s) => s !== k) : [...sets, k])} />{KEY_SETS[k].title}</label>)}</li>
    <li className="grid gap-2"><h3 className="font-semibold">2. Make a key on Roblox</h3><p className="text-[14px]">The page opens with those permissions ticked. Give the key a name, choose which experiences it covers, then press Save &amp; Generate Key.</p><a className="btn btn-line justify-self-start" href={keyPageLink(sets)} target="_blank" rel="noreferrer">Open Roblox’s key page<ExternalLink size={14} /></a></li>
    <li><form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); const k = key; setKey(''); void cloud.saveKey(k); }}><h3 className="font-semibold">3. Give it to your server</h3><div className="flex gap-2"><input className="field font-mono" type="password" autoComplete="off" aria-label="Roblox API key" placeholder="Paste the key" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-main" disabled={!key.trim()}>Connect</button></div><p className="flex gap-1.5 text-[13px] text-muted"><ShieldCheck size={15} className="mt-0.5 shrink-0" />It goes straight to your server, which stores it encrypted and never sends it back. This page forgets it.</p></form></li>
    {cloud.oauth && <li className="grid gap-2"><h3 className="font-semibold">Or sign in with Roblox</h3><p className="text-[13px] text-muted">Good for pictures and settings. Roblox’s guide says publishing a place needs a key.</p><button type="button" className="btn btn-line justify-self-start" onClick={() => { const w = window.open('', '_blank'); void cloud.client.oauthUrl().then(({ url }) => { if (w) w.location.href = url; else location.href = url; }); }}>Sign in with Roblox</button><button type="button" className="justify-self-start text-[13px] underline" onClick={() => void cloud.look()}>I have signed in</button></li>}
  </ol>;
}
const ICON = { waiting: <Circle size={15} className="text-muted" />, working: <LoaderCircle size={15} className="animate-spin" />, done: <Check size={15} className="text-good" />, failed: <X size={15} className="text-bad" /> };
function Ready() {
  const c = cloud, t = c.target, [tab, setTab] = useState<'publish' | 'versions' | 'account'>('publish'), [sure, setSure] = useState(false), [back, setBack] = useState<Version | null>(null);
  return <><Segmented label="Section" value={tab} onChange={setTab} options={[['publish', 'Publish'], ['versions', 'Versions'], ['account', 'Account']]} />
    {tab === 'publish' && <><Pick />
      {t && <Checks />}
      {t && !sure && <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-main" disabled={!!c.busy} onClick={() => setSure(true)}><CloudUpload size={17} />Publish…</button><button type="button" className="btn btn-line" disabled={!!c.busy} onClick={() => void c.publish(false)}>Save to Roblox, not live</button></div>}
      {t && sure && <div role="alertdialog" aria-label="Publish now?" className="card grid gap-2 border-2 border-accent p-3"><b>Publish “{editor.doc.meta.name}” to {t.experience}, {t.placeName}?</b><p className="text-[14px]">It replaces what is live there now. Anyone who can play that experience gets this version. You can go back to an earlier one under Versions.</p><p className="text-[13px] text-muted">StudioR has tested it only in its own preview.</p><div className="flex gap-2"><button type="button" className="btn btn-go" onClick={() => { setSure(false); void c.publish(true); }}>Publish now</button><button type="button" className="btn btn-line" onClick={() => setSure(false)}>Not yet</button></div></div>}
      {c.steps.length > 0 && <ol className="space-y-1.5 text-[14px]" aria-live="polite">{c.steps.map((s) => <li key={s.title} className="flex gap-2"><span className="mt-0.5">{ICON[s.state]}</span><span>{s.title}{s.note && <span className="block text-[12px] text-muted">{s.note}</span>}</span></li>)}</ol>}
      {c.result && t && <div className="card grid gap-2 p-3"><b>{c.result.published ? `Version ${c.result.version} is live` : `Version ${c.result.version} is saved on Roblox`}</b>{c.result.notes.map((n, i) => <p key={i} className="text-[13px] text-muted">{n}</p>)}<div className="flex flex-wrap gap-2"><a className="btn btn-main" href={`https://www.roblox.com/games/start?placeId=${t.place}`} target="_blank" rel="noreferrer">Play it in the Roblox app</a><button type="button" className="btn btn-line" disabled={!!c.busy} onClick={() => void c.check()}>Check it in the real engine</button>{c.result.published && <button type="button" className="btn btn-line" disabled={!!c.busy} onClick={() => void c.restart()}>Restart servers</button>}</div>
        {c.engine && <div role="status" className="text-[13px]">{c.engine.same ? <p className="flex items-center gap-1.5"><Check size={15} className="text-good" />Roblox opened version {c.engine.version} and found everything StudioR sent. Every module loaded.</p> : <ul className="list-disc pl-5">{[...c.engine.differences, ...c.engine.broken].slice(0, 20).map((d, i) => <li key={i}>{d}</li>)}</ul>}</div>}</div>}</>}
    {tab === 'versions' && (t ? <div className="grid gap-2">{c.versions.map((v) => <div key={v.version} className="card flex items-center gap-2 p-2 pl-3"><div className="flex-1"><b>Version {v.version}</b>{v.published && <span className="ml-2 rounded bg-raised px-1.5 text-[12px]">published</span>}<span className="block text-[12px] text-muted">{v.at ? new Date(v.at).toLocaleString() : ''} {v.title}</span></div>{back === v ? <><button type="button" className="btn btn-go" onClick={() => { setBack(null); void c.rollback(v); }}>Yes, go back</button><button type="button" className="btn" onClick={() => setBack(null)}>No</button></> : <button type="button" className="btn btn-line" disabled={!!c.busy} onClick={() => setBack(v)}><RotateCcw size={15} />Go back to this</button>}</div>)}{!c.versions.length && <p className="text-muted">No versions to show. This needs the “universe.place:read” permission on the key.</p>}</div> : <p className="text-muted">Pick a place first, under Publish.</p>)}
    {tab === 'account' && <div className="grid gap-3 text-[14px]"><p>{c.account?.key ? <>Connected with the key “{c.account.key.name}”{c.account.key.expires ? `, which expires ${new Date(c.account.key.expires).toLocaleDateString()}` : ''}.</> : `Signed in as ${c.account?.oauth?.name ?? ''}.`}</p><div><span className="label">What it may do</span><ul className="font-mono text-[12px]">{(c.account?.key?.scopes ?? c.account?.oauth?.scopes ?? []).map((s) => <li key={s}>{s}</li>)}</ul></div><button type="button" className="btn btn-line justify-self-start" onClick={() => void c.disconnect()}>Disconnect and delete the key from the server</button></div>}
  </>;
}
function Pick() {
  const c = cloud, t = c.target, [id, setId] = useState(''), [name, setName] = useState(editor.doc.meta.name), [open, setOpen] = useState(!t);
  if (t && !open) return <div className="card flex items-center gap-3 p-3"><div className="flex-1"><span className="label">Goes to</span><b className="block">{t.experience}</b><span className="text-[13px] text-muted">{t.placeName}{t.last ? `, last sent as version ${t.last.version}` : ''}</span></div><button type="button" className="btn btn-line" onClick={() => setOpen(true)}>Change</button></div>;
  return <section className="grid gap-3"><h3 className="font-semibold">Where should it go?</h3>
    {c.experiences.length > 0 && <div className="scroll grid max-h-56 gap-1">{c.experiences.map((e) => <button key={e.id} type="button" aria-pressed={t?.universe === e.id} className="btn btn-line !justify-start" onClick={() => void c.pickExperience(e).then(() => setOpen(false))}>{e.name}</button>)}</div>}
    {t && c.places.length > 1 && <label className="grid gap-1"><span className="label">Place</span><select className="field" value={t.place} onChange={(e) => { const p = c.places.find((x) => x.id === e.target.value)!; void c.setTarget({ ...t, place: p.id, placeName: p.name }); }}>{c.places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void c.addById(id.trim()).then(() => { if (cloud.target) setOpen(false); }); }}><input className="field" inputMode="numeric" aria-label="Experience id" placeholder="Or an experience (universe) id, for private ones" value={id} onChange={(e) => setId(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-line" disabled={!/^\d+$/.test(id.trim())}>Find</button></form>
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void c.create(name.trim()).then(() => { if (cloud.target) setOpen(false); }); }}><input className="field" aria-label="New experience name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button type="submit" className="btn btn-line" disabled={!name.trim() || !!c.busy}>Make a new one</button></form>
    <p className="text-[12px] text-muted">A new experience is private until you open it up on Roblox. Roblox calls this request experimental.</p></section>;
}
function Checks() {
  const r = compatibility(editor.doc), need = lacking(cloud.account, 'uploadPlace');
  if (!r.blockers.length && !need.length) return <p className="flex items-center gap-1.5 text-[14px]"><Check size={16} className="text-good" />Nothing in the project should stop it from working on Roblox.</p>;
  return <div className="card p-3 text-[14px]"><b>Look at these first</b><ul className="list-disc pl-5">{need.map((n) => <li key={n}>The key lacks the permission {n}</li>)}{r.blockers.slice(0, 8).map((b) => <li key={b}>{b}</li>)}</ul></div>;
}
