import createLuauAnalysis from '@/luau-wasm/luau-analysis.js';

export interface Diagnostic { l0: number; c0: number; l1: number; c1: number; severity: 'error' | 'warning'; code: string; message: string }
export interface Completion { label: string; kind: string; type?: string; deprecated?: boolean; owner?: string; insert?: string }
export interface Hover { l0: number; c0: number; l1: number; c1: number; label: string; owner: string; type: string }

/** Roblox's own type checker and autocomplete, compiled to WebAssembly. Used by the editor's worker and by the tests. */
export class Analysis {
  private constructor(private m: { cwrap(n: string, r: string | null, a: string[]): (...a: unknown[]) => unknown }) {}
  static async load(definitions: string, wasmBinary?: Uint8Array): Promise<Analysis> {
    const opts: Record<string, unknown> = {};
    if (wasmBinary) opts.wasmBinary = wasmBinary; else { const url = (await import('@/luau-wasm/luau-analysis.wasm?url')).default; opts.locateFile = () => url; }
    const a = new Analysis((await createLuauAnalysis(opts)) as never);
    if (!a.m.cwrap('an_init', 'number', ['string', 'number'])(definitions, 1)) throw new Error('The Roblox type definitions did not load: ' + (a.m.cwrap('an_result', 'string', [])() as string).slice(0, 300));
    return a;
  }
  private call<T>(fn: string, ret: string | null, types: string[], ...args: unknown[]) { return this.m.cwrap(fn, ret, types)(...args) as T; }
  /** Names of instances in the project, so workspace.Door has a type. */
  children(list: [name: string, cls: string][]) { this.call('an_children', null, ['string'], list.map(([n, c]) => `${n}\t${c}`).join('\n')); }
  set(name: string, source: string) { this.call('an_set', null, ['string', 'string'], name, source); }
  remove(name: string) { this.call('an_remove', null, ['string'], name); }
  clear() { this.call('an_clear', null, []); }
  check(name: string): Diagnostic[] { return JSON.parse(this.call<string>('an_check', 'string', ['string'], name)) as Diagnostic[]; }
  complete(name: string, line: number, col: number): Completion[] { return JSON.parse(this.call<string>('an_complete', 'string', ['string', 'number', 'number'], name, line, col)) as Completion[]; }
  hover(name: string, line: number, col: number): Hover | null { const h = JSON.parse(this.call<string>('an_hover', 'string', ['string', 'number', 'number'], name, line, col)) as Partial<Hover>; return h.type ? (h as Hover) : null; }
  parse(source: string): Diagnostic[] { return JSON.parse(this.call<string>('an_parse', 'string', ['string'], source)) as Diagnostic[]; }
}
