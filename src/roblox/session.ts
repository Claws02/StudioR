import { useSyncExternalStore } from 'react';
import { setPublisher, setServerInfo } from '@/ai/studio';
import { checkpoint } from '@/app/project';
import { localAssets, updateAsset } from '@/components/assets';
import { editor } from '@/editor/editor';
import { kv } from '@/storage/db';
import { type Account, CloudError, type Experience, limitedTo, type Place, RobloxClient, type Version } from './client';
import { compareWithEngine, ENGINE_CHECK, type EngineReport, publishPlace, type PublishResult, type PublishStep } from './publish';

/** Where a project goes on Roblox, and what the last upload did. Kept per project on this device. */
export interface Target { universe: string; experience: string; place: string; placeName: string; last?: { version: string; at: number; published: boolean } }
type Stage = 'checking' | 'no-server' | 'not-set-up' | 'locked' | 'no-key' | 'ready';
class Cloud {
  client = new RobloxClient();
  stage: Stage = 'checking';
  account: Account | null = null;
  experiences: Experience[] = [];
  places: Place[] = [];
  versions: Version[] = [];
  target: Target | null = null;
  steps: PublishStep[] = [];
  result: PublishResult | null = null;
  engine: EngineReport | null = null;
  busy = '';
  error: { text: string; hint: string } | null = null;
  oauth = false;
  private version = 0;
  private listeners = new Set<() => void>();
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.version;
  bump() { this.version++; for (const l of [...this.listeners]) l(); }
  get user() { return this.account?.key?.user ?? this.account?.oauth?.user ?? ''; }

  async open() {
    const url = (await kv.get<string>('server').catch(() => undefined)) ?? '';
    let pass = '';
    try { pass = sessionStorage.getItem('studior-pass') ?? ''; } catch { /* private mode */ }
    if (this.client.url !== url) this.client = new RobloxClient(url, pass);
    this.target = (await kv.get<Target>(`target:${editor.projectId}`).catch(() => undefined)) ?? null;
    this.steps = []; this.result = null; this.engine = null; this.error = null;
    await this.look();
  }
  /** Finds out how far the connection goes. Each stage has its own screen. */
  async look() {
    this.stage = 'checking'; this.bump();
    try { this.oauth = (await this.client.health()).oauth; } catch (e) { this.stage = e instanceof CloudError && e.status === 503 ? 'not-set-up' : 'no-server'; this.bump(); return; }
    try { this.account = await this.client.account(); } catch (e) { this.stage = 'locked'; if (e instanceof CloudError && e.status !== 401) this.fail(e); this.bump(); return; }
    this.stage = this.account.key || this.account.oauth ? 'ready' : 'no-key';
    this.wire();
    this.bump();
    if (this.stage === 'ready') await this.run('Looking up your experiences', async () => { this.experiences = await this.reachable(); if (this.target) await this.showVersions(); });
  }
  /** Public experiences, and the ones the key names. Roblox's public list leaves out private ones, which is where a first test belongs. */
  private async reachable(): Promise<Experience[]> {
    const only = limitedTo(this.account), open = this.user ? await this.client.experiences(this.user).catch((e: unknown) => { if (!only.length) throw e; return []; }) : [];
    const named = await Promise.all(only.slice(0, 20).map((id) => open.find((e) => e.id === id) ?? this.client.experience(id).catch(() => null)));
    return only.length ? named.filter((e) => e !== null) : open;
  }
  private wire() {
    setServerInfo(() => ({ url: this.client.url, headers: this.client.headers() }));
    setPublisher(this.stage === 'ready' && this.target ? async () => { const r = await this.publish(true); if (!r) throw new Error(this.error?.text ?? 'Publishing did not finish'); return { version: r.version ?? '', url: `https://www.roblox.com/games/${this.target!.place}` }; } : undefined);
  }
  async run<T>(what: string, fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = what; this.error = null; this.bump();
    try { return await fn(); } catch (e) { this.fail(e); return undefined; } finally { this.busy = ''; this.bump(); }
  }
  private fail(e: unknown) { this.error = { text: e instanceof Error ? e.message : String(e), hint: e instanceof CloudError ? e.hint : '' }; if (e instanceof CloudError && e.status === 401 && /Sign in to this server/.test(e.message)) this.stage = 'locked'; }

  async useServer(url: string) { const u = url.trim().replace(/\/+$/, ''); await kv.set('server', u); this.client = new RobloxClient(u); await this.look(); }
  signIn(passcode: string) { return this.run('Signing in', async () => { await this.client.signIn(passcode); try { if (this.client.pass) sessionStorage.setItem('studior-pass', this.client.pass); } catch { /* private mode */ } await this.look(); }); }
  saveKey(key: string) { return this.run('Checking the key with Roblox', async () => { await this.client.saveKey(key); await this.look(); }); }
  disconnect() { return this.run('Disconnecting', async () => { await this.client.disconnect(); this.experiences = []; this.places = []; this.versions = []; await this.look(); }); }

  pickExperience(e: Experience) { return this.run('Looking up its places', async () => { this.places = await this.client.places(e.id).catch(() => []); if (!this.places.length && e.rootPlace) this.places = [{ id: e.rootPlace, name: e.name }]; const p = this.places.find((x) => x.id === e.rootPlace) ?? this.places[0]; if (!p) throw new CloudError('That experience has no place StudioR can see', 'Check the id, and that the key covers this experience.', 0); await this.setTarget({ universe: e.id, experience: e.name, place: p.id, placeName: p.name }); }); }
  addById(id: string) { return this.run('Looking up the experience', async () => { const e = await this.client.experience(id); this.experiences = [e, ...this.experiences.filter((x) => x.id !== e.id)]; await this.pickExperience(e); }); }
  create(name: string) { return this.run('Making a new experience', async () => { const r = await this.client.createExperience(), e = { id: r.universeId, name, rootPlace: r.placeId }; await this.client.call('placeUpdate', { universe: r.universeId, place: r.placeId }, { query: { updateMask: 'displayName' }, body: { displayName: name } }).catch(() => {}); this.experiences = [e, ...this.experiences]; await this.pickExperience(e); }); }
  async setTarget(t: Target | null) { this.target = t; await kv.set(`target:${editor.projectId}`, t); this.versions = []; this.wire(); this.bump(); if (t) await this.showVersions(); }
  async showVersions() { if (this.target) this.versions = await this.client.history(this.target.place).catch(() => []); this.bump(); }

  async publish(live: boolean): Promise<PublishResult | undefined> {
    const t = this.target;
    if (!t) return undefined;
    this.result = null; this.engine = null;
    return this.run(live ? 'Publishing' : 'Saving to Roblox', async () => {
      await checkpoint(live ? 'Published to Roblox' : 'Saved to Roblox', true);
      const r = await publishPlace({ client: this.client, doc: editor.doc, assets: localAssets(), user: this.user, place: t.place, publish: live, saveAsset: updateAsset, onStep: (s) => { this.steps = s; this.bump(); } });
      this.result = r;
      await this.setTarget({ ...t, last: { version: r.version ?? '', at: Date.now(), published: live } });
      return r;
    });
  }
  check() { const t = this.target, v = this.result?.version ?? t?.last?.version; if (!t || !v) return Promise.resolve(undefined); return this.run('Opening it in the real Roblox engine', async () => { const r = await this.client.runInRoblox(t.universe, t.place, v, ENGINE_CHECK); if (r.state !== 'COMPLETE') throw new CloudError(`The check ended as ${r.state}`, r.error || r.logs.slice(-3).join(' '), 0); this.engine = compareWithEngine(editor.doc, r.results[0], v); }); }
  rollback(v: Version) { return this.run(`Going back to version ${v.version}`, async () => { await this.client.rollback(this.target!.place, v.version); await this.showVersions(); }); }
  restart() { return this.run('Restarting servers', () => this.client.restart(this.target!.universe)); }
}
export const cloudSession = new Cloud();
export const useCloud = () => useSyncExternalStore(cloudSession.subscribe, cloudSession.get, cloudSession.get);
