import { Analysis } from './engine';

type Req = { id: number; op: string; args: unknown[] };
let engine: Promise<Analysis> | null = null;
self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, op, args } = e.data;
  try {
    if (op === 'load') { engine = fetch(args[0] as string).then((r) => { if (!r.ok) throw new Error(`Type definitions: ${r.status}`); return r.text(); }).then((t) => Analysis.load(t)); await engine; self.postMessage({ id, ok: true }); return; }
    if (!engine) throw new Error('The script checker has not started');
    const a = await engine;
    const out = (a as unknown as Record<string, (...x: unknown[]) => unknown>)[op]!(...args);
    self.postMessage({ id, ok: true, out });
  } catch (err) { self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) }); }
};
