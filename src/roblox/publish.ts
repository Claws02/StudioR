import type { Node, SceneDoc } from '@/scene/doc';
import { SceneDoc as Doc } from '@/scene/doc';
import { exportModel, exportPlace } from '@/scene/serialization';
import { prepareForRoblox } from '@/scene/serialization/prepare';
import { type PropValue, pv } from '@/scene/values/types';
import type { StoredAsset } from '@/storage/db';
import type { RobloxClient, UploadResult } from './client';

const LOCAL = 'studior://asset/';
/** Pictures kept only on this device that the project uses. Roblox needs its own copy of each. */
export function localPictures(doc: SceneDoc, all: StoredAsset[]): StoredAsset[] {
  const used = new Set<string>();
  for (const n of doc.all()) for (const v of Object.values(n.props)) { const u = uriOf(v); if (u?.startsWith(LOCAL)) used.add(u.slice(LOCAL.length)); }
  return all.filter((a) => used.has(a.id));
}
export const CLIP = 'studior://clip/';
/** Clips that an Animation object points at by name. Only those need a copy on Roblox; Clips.play reads the rest from the game. */
export function localClips(doc: SceneDoc): Node[] {
  const used = new Set([...doc.all()].filter((n) => n.cls === 'Animation').map((n) => uriOf(n.props.AnimationContent ?? n.props.AnimationId ?? pv('string', ''))).filter((u): u is string => !!u?.startsWith(CLIP)).map((u) => u.slice(CLIP.length)));
  return [...doc.all()].filter((n) => n.cls === 'KeyframeSequence' && used.has(n.name));
}
const print = (b: Uint8Array) => { let h = 0x811c9dc5; for (const x of b) h = Math.imul(h ^ x, 0x01000193); return (h >>> 0).toString(16); };
const uriOf = (v: PropValue) => (v.t === 'ContentId' ? v.v : v.t === 'Content' && v.v && 'uri' in v.v ? v.v.uri : null);

export interface PublishStep { title: string; state: 'waiting' | 'working' | 'done' | 'failed'; note: string }
export interface PublishResult extends UploadResult { bytes: number; notes: string[]; pictures: number }
/** Uploads what Roblox lacks, writes the place file, sends it and waits until Roblox says what happened to it. */
export async function publishPlace(o: { client: RobloxClient; doc: SceneDoc; assets: StoredAsset[]; user: string; place: string; publish: boolean; onStep(s: PublishStep[]): void; saveAsset(a: StoredAsset): Promise<void>; wait?: (ms: number) => Promise<void>; signal?: AbortSignal }): Promise<PublishResult> {
  const steps: PublishStep[] = ['Upload pictures and animations', 'Write the place file', 'Send it to Roblox', o.publish ? 'Publish' : 'Save without publishing'].map((title) => ({ title, state: 'waiting', note: '' })), show = () => o.onStep(steps.map((s) => ({ ...s })));
  const run = async <T>(i: number, fn: () => Promise<[T, string]>): Promise<T> => { const s = steps[i]!; s.state = 'working'; show(); try { const [v, note] = await fn(); s.state = 'done'; s.note = note; show(); return v; } catch (e) { s.state = 'failed'; s.note = e instanceof Error ? e.message : String(e); show(); throw e; } };
  const ids = new Map<string, string>();
  const count = await run(0, async () => {
    const list = localPictures(o.doc, o.assets);
    let sent = 0;
    for (const a of list) {
      let id = a.robloxId;
      if (!id) { const r = await o.client.finish(await o.client.uploadImage(o.user, a.name, new Blob([a.data as BlobPart], { type: a.type })), o.wait, o.signal); if (!r.assetId) throw new Error(`Roblox took "${a.name}" but gave no id for it`); id = r.assetId; sent++; await o.saveAsset({ ...a, robloxId: id }); }
      ids.set(LOCAL + a.id, `rbxassetid://${id}`);
    }
    const clips = localClips(o.doc);
    for (const c of clips) {
      const file = exportModel(o.doc, [c.id], 'rbxl').bytes, mark = print(new TextEncoder().encode(JSON.stringify([...o.doc.walk(c.id)].map((n) => [n.name, n.props]))));
      let id = c.attrs.AssetMark?.v === mark ? String(c.attrs.AssetId?.v ?? '') : '';
      if (!id) { const r = await o.client.finish(await o.client.uploadAnimation(o.user, c.name, new Blob([file as BlobPart])), o.wait, o.signal); if (!r.assetId) throw new Error(`Roblox took the animation "${c.name}" but gave no id for it`); id = r.assetId; sent++; o.doc.transact('Animation uploaded', () => o.doc.setAttrs(c.id, { AssetId: pv('string', id), AssetMark: pv('string', mark) })); }
      ids.set(CLIP + c.name, `rbxassetid://${id}`);
    }
    const all = list.length + clips.length;
    return [sent, all ? `${sent} new, ${all - sent} already there. Roblox reviews uploads before others see them` : 'None needed'];
  });
  const file = await run(1, async () => {
    const copy = new Doc();
    copy.load(structuredClone(o.doc.toJSON()));
    copy.transact('Use uploaded pictures', () => { for (const n of [...copy.all()]) for (const [k, v] of Object.entries(n.props)) { const to = ids.get(uriOf(v) ?? ''); if (to) copy.setProp(n.id, k, v.t === 'Content' ? pv('Content', { uri: to }) : pv('ContentId', to)); } });
    const p = prepareForRoblox(copy), r = exportPlace(p.doc, 'rbxl');
    return [{ bytes: r.bytes, notes: [...p.notes, ...r.losses] }, `${(r.bytes.length / 1024).toFixed(0)} KB`];
  });
  const first = await run(2, async () => { const r = await o.client.uploadPlace(o.place, new Blob([file.bytes as BlobPart]), 'rbxl', o.publish); return [r, 'Roblox has the file']; });
  const done = await run(3, async () => {
    const r = await o.client.finish(first, o.wait, o.signal);
    if (o.publish && r.published === false) throw new Error(`Version ${r.version ?? '?'} was saved, but Roblox did not publish it. The key may lack the publish permission`);
    return [r, `Version ${r.version ?? 'unknown'}${o.publish ? ' is live' : ' is saved, players do not see it'}`];
  });
  return { ...done, bytes: file.bytes.length, notes: file.notes, pictures: count };
}

/** A script that opens the uploaded place in Roblox's own engine and reports what it found, to compare with what was sent. */
export const ENGINE_CHECK = `local counts, broken = {}, {}
for _, name in { "Workspace", "Lighting", "ReplicatedStorage", "ReplicatedFirst", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer" } do
	local service = game:GetService(name)
	local total, classes = 0, {}
	for _, item in service:GetDescendants() do
		if item.ClassName ~= "Camera" and item.ClassName ~= "Terrain" then
			total += 1
			classes[item.ClassName] = (classes[item.ClassName] or 0) + 1
		end
		if item:IsA("ModuleScript") then
			local ok, message = pcall(require, item)
			if not ok then
				table.insert(broken, item:GetFullName() .. ": " .. tostring(message))
			end
		end
	end
	counts[name] = { total = total, classes = classes }
end
return { counts = counts, broken = broken, place = game.PlaceId, version = game.PlaceVersion }`;
export interface EngineReport { same: boolean; differences: string[]; broken: string[]; version: string }
/** Compares what the real engine loaded with what StudioR sent. */
export function compareWithEngine(doc: SceneDoc, result: unknown, version: string): EngineReport {
  const r = result as { counts?: Record<string, { total: number; classes: Record<string, number> }>; broken?: string[] | Record<string, never> }, differences: string[] = [], sent = prepareForRoblox(doc).doc;
  for (const [name, got] of Object.entries(r.counts ?? {})) {
    const s = sent.service(name), mine: Record<string, number> = {};
    if (s) for (const n of sent.walk(s.id)) if (n.id !== s.id && n.cls !== 'Camera' && n.cls !== 'Terrain') mine[n.cls] = (mine[n.cls] ?? 0) + 1;
    for (const c of new Set([...Object.keys(mine), ...Object.keys(got.classes ?? {})])) { const a = mine[c] ?? 0, b = got.classes?.[c] ?? 0; if (a !== b && !(a === 0 && ['StarterPlayerScripts', 'StarterCharacterScripts'].includes(c))) differences.push(`${name}: sent ${a} ${c}, Roblox has ${b}`); }
  }
  if (!r.counts) differences.push('Roblox returned no result');
  const broken = Array.isArray(r.broken) ? r.broken : [];
  return { same: differences.length === 0 && broken.length === 0, differences, broken, version };
}
