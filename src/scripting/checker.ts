import type { SceneDoc } from '@/scene/doc';
import type { Completion, Diagnostic, Hover } from './engine';
import { childNames, moduleName, scriptsOf, sourceOf } from './project';

/** Talks to the type checker in its worker and keeps it holding the same scripts as the project. */
export class Checker {
  private worker: Worker | null = null;
  private waiting = new Map<number, { ok: (v: unknown) => void; bad: (e: Error) => void }>();
  private next = 1;
  private sent = new Map<string, string>();
  private kids = '';
  ready: Promise<void> | null = null;

  start(): Promise<void> {
    this.ready ??= (async () => {
      this.worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; out: unknown; error: string }>) => { const w = this.waiting.get(e.data.id); this.waiting.delete(e.data.id); if (e.data.ok) w?.ok(e.data.out); else w?.bad(new Error(e.data.error)); };
      this.worker.onerror = (e) => { for (const w of this.waiting.values()) w.bad(new Error(e.message || 'The script checker stopped')); this.waiting.clear(); };
      await this.ask('load', new URL('luau/roblox.d.luau', document.baseURI).href);
    })();
    return this.ready;
  }
  private ask<T>(op: string, ...args: unknown[]): Promise<T> {
    return new Promise((ok, bad) => { const id = this.next++; this.waiting.set(id, { ok: ok as (v: unknown) => void, bad }); this.worker!.postMessage({ id, op, args }); });
  }
  /** Sends whatever changed since last time. */
  async sync(doc: SceneDoc) {
    await this.start();
    const now = new Map(scriptsOf(doc).map((n) => [moduleName(doc, n.id), sourceOf(doc, n.id)]));
    for (const k of this.sent.keys()) if (!now.has(k)) { this.sent.delete(k); void this.ask('remove', k); }
    for (const [k, v] of now) if (this.sent.get(k) !== v) { this.sent.set(k, v); void this.ask('set', k, v); }
    const names = childNames(doc), key = JSON.stringify(names);
    if (key !== this.kids) { this.kids = key; void this.ask('children', names); }
  }
  check(name: string) { return this.ask<Diagnostic[]>('check', name); }
  complete(name: string, line: number, col: number) { return this.ask<Completion[]>('complete', name, line, col); }
  hover(name: string, line: number, col: number) { return this.ask<Hover | null>('hover', name, line, col); }
  async checkAll(doc: SceneDoc): Promise<{ id: string; path: string; problems: Diagnostic[] }[]> {
    await this.sync(doc);
    return Promise.all(scriptsOf(doc).map(async (n) => ({ id: n.id, path: doc.path(n.id), problems: await this.check(moduleName(doc, n.id)) })));
  }
}
export const checker = new Checker();
