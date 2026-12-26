import type { DocJson } from '@/scene/doc';
import { fromUtf8, utf8 } from '@/shared/bytes';

/** Projects, checkpoints and pictures, kept in this browser. Nothing here leaves the device. */
export interface ProjectInfo { id: string; name: string; created: number; updated: number; parts: number; scripts: number; bytes: number; thumb?: string }
export interface Checkpoint { id: string; project: string; label: string; at: number; auto: boolean; data: Uint8Array }
export interface StoredAsset { id: string; project: string; name: string; type: string; data: Uint8Array; robloxId?: string }

const STORES = { projects: 'id', docs: 'id', checkpoints: 'id', assets: 'id', kv: 'k' } as const;
let opening: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opening ??= new Promise((ok, bad) => {
    if (typeof indexedDB === 'undefined') { bad(new Error('This browser has no local storage for projects')); return; }
    const r = indexedDB.open('studior', 1);
    r.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name, { keyPath });
      r.transaction!.objectStore('checkpoints').createIndex('project', 'project');
      r.transaction!.objectStore('assets').createIndex('project', 'project');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { opening = null; bad(r.error ?? new Error('Local storage could not be opened')); };
  });
  return opening;
}
async function run<T>(store: keyof typeof STORES, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((ok, bad) => {
    const tx = d.transaction(store, mode), r = fn(tx.objectStore(store));
    // Wait for the whole transaction, so a write that runs out of space is reported and not assumed.
    if (mode === 'readwrite') { tx.oncomplete = () => ok(r.result); tx.onabort = () => bad(tx.error ?? new Error('Saving failed')); } else r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error ?? new Error('Local storage failed'));
  });
}

async function pipe(data: Uint8Array, s: GenericTransformStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(s as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());
}
export const packDoc = (j: DocJson) => pipe(utf8(JSON.stringify(j)), new CompressionStream('gzip'));
export const unpackDoc = async (b: Uint8Array) => JSON.parse(fromUtf8(await pipe(b, new DecompressionStream('gzip')))) as DocJson;
/** randomUUID exists only on secure pages, and StudioR also runs over plain http on a home network. */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export const projects = {
  list: async () => (await run<ProjectInfo[]>('projects', 'readonly', (s) => s.getAll())).sort((a, b) => b.updated - a.updated),
  async save(info: ProjectInfo, doc: DocJson) {
    const data = await packDoc(doc);
    await run('docs', 'readwrite', (s) => s.put({ id: info.id, data }));
    await run('projects', 'readwrite', (s) => s.put({ ...info, bytes: data.length }));
  },
  rename: async (id: string, name: string) => { const p = await run<ProjectInfo>('projects', 'readonly', (s) => s.get(id)); if (p) await run('projects', 'readwrite', (s) => s.put({ ...p, name })); },
  async load(id: string): Promise<DocJson> {
    const r = await run<{ data: Uint8Array } | undefined>('docs', 'readonly', (s) => s.get(id));
    if (!r) throw new Error('That project is no longer in this browser');
    return unpackDoc(r.data);
  },
  async remove(id: string) {
    await run('projects', 'readwrite', (s) => s.delete(id));
    await run('docs', 'readwrite', (s) => s.delete(id));
    for (const c of await checkpoints.list(id)) await checkpoints.remove(c.id);
    for (const a of await assets.list(id)) await assets.remove(a.id);
  },
};
const AUTO_KEEP = 25;
export const checkpoints = {
  list: async (project: string) => (await run<Checkpoint[]>('checkpoints', 'readonly', (s) => s.index('project').getAll(project))).sort((a, b) => b.at - a.at),
  async add(project: string, label: string, doc: DocJson, auto = false): Promise<Checkpoint> {
    const c: Checkpoint = { id: newId(), project, label, at: Date.now(), auto, data: await packDoc(doc) };
    await run('checkpoints', 'readwrite', (s) => s.put(c));
    if (auto) for (const old of (await this.list(project)).filter((x) => x.auto).slice(AUTO_KEEP)) await this.remove(old.id);
    return c;
  },
  remove: (id: string) => run('checkpoints', 'readwrite', (s) => s.delete(id)),
};
export const assets = {
  list: (project: string) => run<StoredAsset[]>('assets', 'readonly', (s) => s.index('project').getAll(project)),
  put: (a: StoredAsset) => run('assets', 'readwrite', (s) => s.put(a)),
  remove: (id: string) => run('assets', 'readwrite', (s) => s.delete(id)),
};
export const kv = {
  get: async <T>(k: string): Promise<T | undefined> => (await run<{ v: T } | undefined>('kv', 'readonly', (s) => s.get(k)))?.v,
  set: (k: string, v: unknown) => run('kv', 'readwrite', (s) => s.put({ k, v })),
  remove: (k: string) => run('kv', 'readwrite', (s) => s.delete(k)),
};
/** Asks the browser not to clear this site's data when space runs low. Safari grants it mostly to Home Screen apps. */
export async function askToPersist(): Promise<boolean> { try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; } }
