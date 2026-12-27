import { type OperationName, OPERATIONS } from './operations';

/** Talks to the person's own StudioR server. No Roblox or AI key ever passes through here except once, on its way in. */
export class CloudError extends Error { constructor(message: string, readonly hint: string, readonly status: number) { super(message); } }
export interface Account { key: { name: string; user: string; scopes: string[]; universes: string[]; expires: string | null } | null; oauth: { user: string; name: string; scopes: string[] } | null; oauthReady: boolean }
export interface Experience { id: string; name: string; rootPlace: string }
export interface Place { id: string; name: string }
export interface Version { version: string; title: string; published: boolean; at: string; type: string }
export interface UploadResult { done: boolean; operation: string; version?: string; published?: boolean; assetId?: string; error?: string }

export class RobloxClient {
  /** '' means the server that served this page. `pass` is a short-lived sign-in for servers at another address. */
  constructor(public url = '', public pass = '', private send: typeof fetch = (...a) => fetch(...a)) {}
  headers(): Record<string, string> { return { 'x-studior': '1', ...(this.pass ? { authorization: `Bearer ${this.pass}` } : {}) }; }
  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let r: Response;
    try { r = await this.send(`${this.url.replace(/\/+$/, '')}/api${path}`, { ...init, headers: { ...this.headers(), ...(init.headers as Record<string, string> | undefined) }, credentials: this.url ? 'omit' : 'same-origin' }); } catch { throw new CloudError('Your StudioR server did not answer', 'Check its address and that it is running.', 0); }
    const text = await r.text();
    let j: unknown;
    try { j = JSON.parse(text); } catch { throw new CloudError(r.status === 404 || r.ok ? 'There is no StudioR server at that address' : `The server answered ${r.status}`, 'This copy of StudioR may be hosted without one. See "How to publish".', r.ok ? 404 : r.status); }
    if (!r.ok) { const e = j as { error?: string; hint?: string }; throw new CloudError(e.error ?? `The server answered ${r.status}`, e.hint ?? '', r.status); }
    return j as T;
  }
  private post<T>(path: string, body: unknown) { return this.request<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  health() { return this.request<{ ok: boolean; app: string; oauth: boolean }>('/health'); }
  async signIn(passcode: string) { const r = await this.post<{ pass?: string }>('/session', { passcode, pass: this.url !== '' }); this.pass = r.pass ?? ''; }
  signOut() { this.pass = ''; return this.request('/session', { method: 'DELETE' }); }
  account() { return this.request<Account>('/roblox/account'); }
  saveKey(key: string) { return this.post<Account>('/roblox/key', { key }); }
  disconnect() { return this.post('/roblox/disconnect', {}); }
  oauthUrl() { return this.post<{ url: string }>('/roblox/oauth/start', {}); }
  aiServices() { return this.request<{ services: Record<string, { url: string; hint: string }> }>('/ai'); }
  saveAiService(s: { name: string; url?: string; key?: string; remove?: boolean }) { return this.post<{ hint?: string }>('/ai', s); }

  call<T>(op: OperationName, params: Record<string, string | number> = {}, more: { query?: Record<string, string | number | boolean>; body?: unknown } = {}) { return this.post<T>(`/roblox/call/${op}`, { params, ...more }); }
  private upload<T>(op: OperationName, params: Record<string, string>, request: unknown, file: Blob, name: string) {
    const f = new FormData();
    f.set('params', JSON.stringify(params)); f.set('request', JSON.stringify(request)); f.set('file', file, name);
    return this.request<T>(`/roblox/call/${op}`, { method: 'POST', body: f });
  }

  async experiences(user: string): Promise<Experience[]> {
    const out: Experience[] = [];
    for (let cursor = '', n = 0; n < 10; n++) {
      const r = await this.call<{ data: { id: number; name: string; rootPlace?: { id: number } }[]; nextPageCursor: string | null }>('experiences', { user }, { query: { limit: 50, accessFilter: 2, ...(cursor ? { cursor } : {}) } });
      out.push(...r.data.map((e) => ({ id: String(e.id), name: e.name, rootPlace: String(e.rootPlace?.id ?? '') })));
      if (!r.nextPageCursor) break;
      cursor = r.nextPageCursor;
    }
    return out;
  }
  async places(universe: string): Promise<Place[]> { const r = await this.call<{ data: { id: number; name: string }[] }>('places', { universe }, { query: { limit: 100 } }); return r.data.map((p) => ({ id: String(p.id), name: p.name })); }
  /** Reads one experience by its id, for private ones the public list leaves out. */
  async experience(universe: string): Promise<Experience> { const r = await this.call<{ displayName: string; rootPlace?: string }>('universe', { universe }); return { id: universe, name: r.displayName, rootPlace: /places\/(\d+)/.exec(r.rootPlace ?? '')?.[1] ?? '' }; }
  async createExperience(templatePlaceId = '95206881'): Promise<{ universeId: string; placeId: string }> { const r = await this.call<{ universeId: number; rootPlaceId: number }>('createExperience', {}, { body: { templatePlaceId: Number(templatePlaceId), isPublish: false } }); return { universeId: String(r.universeId), placeId: String(r.rootPlaceId) }; }

  async uploadPlace(place: string, file: Blob, format: 'rbxl' | 'rbxlx', publish: boolean): Promise<UploadResult> {
    const type = format === 'rbxlx' ? 'application/xml' : 'application/octet-stream';
    return this.result(await this.upload('uploadPlace', { place }, { assetId: Number(place), assetType: 'Place', published: publish }, new Blob([file], { type }), `place.${format}`));
  }
  async uploadImage(user: string, name: string, file: Blob): Promise<UploadResult> { return this.result(await this.upload('uploadAsset', {}, { assetType: 'Image', displayName: name.slice(0, 50) || 'Picture', description: 'Uploaded from StudioR', creationContext: { creator: { userId: user } } }, file, name)); }
  /** Roblox takes animations as an .rbxm that holds one KeyframeSequence. */
  async uploadAnimation(user: string, name: string, rbxm: Blob): Promise<UploadResult> { return this.result(await this.upload('uploadAsset', {}, { assetType: 'Animation', displayName: name.slice(0, 50) || 'Animation', description: 'Uploaded from StudioR', creationContext: { creator: { userId: user } } }, new Blob([rbxm], { type: 'model/x-rbxm' }), `${name}.rbxm`)); }
  private result(r: unknown): UploadResult {
    const j = r as { path?: string; operationId?: string; done?: boolean; error?: { message?: string }; response?: { revisionId?: string; isPublished?: boolean; assetId?: string; moderationResult?: { moderationState?: string } } };
    return { done: j.done === true, operation: j.operationId ?? /operations\/([\w-]+)/.exec(j.path ?? '')?.[1] ?? '', ...(j.response?.revisionId ? { version: j.response.revisionId } : {}), ...(j.response?.isPublished !== undefined ? { published: j.response.isPublished } : {}), ...(j.response?.assetId ? { assetId: j.response.assetId } : {}), ...(j.error ? { error: j.error.message ?? 'Roblox did not say why' } : {}) };
  }
  /** Waits for an upload to finish, asking a little less often each time. */
  async finish(first: UploadResult, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), signal?: AbortSignal): Promise<UploadResult> {
    let r = first;
    for (let ms = 1000, spent = 0; !r.done && !r.error; ms = Math.min(ms * 1.5, 8000)) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      if (!r.operation) throw new CloudError('Roblox accepted the file but gave nothing to follow', 'Look at the version history to see if it arrived.', 0);
      if (spent > 180_000) throw new CloudError('Roblox is still working on the file after three minutes', 'It may still arrive. Look at the version history before sending it again.', 0);
      await wait(ms); spent += ms;
      const op = r.operation;
      r = { ...this.result(await this.call('operation', { operation: op })), operation: op };
    }
    if (r.error) throw new CloudError(`Roblox did not take the file: ${r.error}`, '', 0);
    return r;
  }
  async history(place: string): Promise<Version[]> { const r = await this.call<{ placeVersions?: { version: string; title?: string; isPublished?: boolean; createdTime?: string; saveType?: string }[] }>('history', { place }, { query: { pageSize: 25 } }); return (r.placeVersions ?? []).map((v) => ({ version: String(v.version), title: v.title ?? '', published: v.isPublished === true, at: v.createdTime ?? '', type: v.saveType ?? '' })); }
  rollback(place: string, version: string) { return this.call('rollback', { place }, { body: { assetVersion: `assets/${place}/versions/${version}` } }); }
  restart(universe: string) { return this.call('restart', { universe }, { body: {} }); }

  /** Opens an uploaded version inside the real Roblox engine and runs a script there. */
  async runInRoblox(universe: string, place: string, version: string, script: string, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<{ state: string; results: unknown[]; error: string; logs: string[] }> {
    const made = await this.call<{ path: string }>('runLuau', { universe, place, version }, { body: { script, timeout: '120s' } }), m = /luau-execution-sessions\/([^/]+)\/tasks\/([^/]+)/.exec(made.path);
    if (!m) throw new CloudError('Roblox started the check but gave nothing to follow', '', 0);
    const at = { universe, place, version, session: m[1]!, task: m[2]! };
    for (let i = 0; i < 60; i++) {
      await wait(Math.min(1000 + i * 250, 4000));
      const t = await this.call<{ state: string; output?: { results?: unknown[] }; error?: { code?: string; message?: string } }>('luauTask', at);
      if (['COMPLETE', 'FAILED', 'CANCELLED'].includes(t.state)) {
        const l = await this.call<{ luauExecutionSessionTaskLogs?: { messages?: string[] }[] }>('luauLogs', at).catch(() => ({ luauExecutionSessionTaskLogs: [] }));
        return { state: t.state, results: t.output?.results ?? [], error: t.error ? `${t.error.code ?? ''} ${t.error.message ?? ''}`.trim() : '', logs: (l.luauExecutionSessionTaskLogs ?? []).flatMap((x) => x.messages ?? []) };
      }
    }
    throw new CloudError('The check in Roblox did not finish in time', '', 0);
  }
}
/** The experiences a key is limited to. Empty means all of them: Roblox writes that as "*". */
export function limitedTo(a: Account | null): string[] { const u = a?.key?.universes ?? []; return u.includes('*') ? [] : u; }
/** Which permissions a request still lacks on the connected key. */
export function lacking(a: Account | null, op: OperationName): string[] {
  const need = OPERATIONS[op].scopes as readonly string[], have = a?.key?.scopes ?? a?.oauth?.scopes ?? [];
  return need.filter((s) => !have.includes(s));
}
