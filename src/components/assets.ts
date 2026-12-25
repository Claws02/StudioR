import { useSyncExternalStore } from 'react';
import { assets, newId, type StoredAsset } from '@/storage/db';

/** Pictures the person added. A part refers to one as studior://asset/<id> until it is uploaded to Roblox. */
export const LOCAL = 'studior://asset/';
const list = new Map<string, StoredAsset>(), urls = new Map<string, string>(), images = new Map<string, { el: HTMLImageElement; ok: boolean }>();
let version = 0;
const listeners = new Set<() => void>();
const bump = () => { version++; listeners.forEach((l) => l()); };
export const useAssets = () => { useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => version); return [...list.values()]; };
export async function openAssets(project: string) {
  for (const u of urls.values()) URL.revokeObjectURL(u);
  list.clear(); urls.clear(); images.clear();
  for (const a of await assets.list(project)) list.set(a.id, a);
  bump();
}
export async function addAsset(project: string, file: File): Promise<StoredAsset> {
  if (!/^image\/(png|jpeg|bmp|webp)$/.test(file.type)) throw new Error('Choose a PNG, JPEG, BMP or WebP picture');
  if (file.size > 20 * 1024 * 1024) throw new Error('Roblox accepts pictures up to 20 MB');
  const a: StoredAsset = { id: newId(), project, name: file.name.replace(/\.\w+$/, ''), type: file.type, data: new Uint8Array(await file.arrayBuffer()) };
  await assets.put(a);
  list.set(a.id, a);
  bump();
  return a;
}
export async function updateAsset(a: StoredAsset) { await assets.put(a); list.set(a.id, a); bump(); }
export async function removeAsset(id: string) { await assets.remove(id); list.delete(id); urls.delete(id); images.delete(LOCAL + id); bump(); }
export const localAssets = () => [...list.values()];
/** A page address for a picture StudioR holds. Roblox's own pictures need its servers, so those give null. */
export function imageUrl(uri: string): string | null {
  if (!uri.startsWith(LOCAL)) return null;
  const id = uri.slice(LOCAL.length), a = list.get(id);
  if (!a) return null;
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([a.data as BlobPart], { type: a.type })));
  return urls.get(id)!;
}
export function imageElement(uri: string, ready: () => void): HTMLImageElement | null {
  const had = images.get(uri);
  if (had) return had.ok ? had.el : null;
  const u = imageUrl(uri);
  if (!u) return null;
  const el = new Image(), rec = { el, ok: false };
  images.set(uri, rec);
  el.onload = () => { rec.ok = true; ready(); };
  el.src = u;
  return null;
}
