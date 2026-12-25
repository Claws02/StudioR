import createLuauVm from '@/luau-wasm/luau-vm.js';
import types from './runtime/types.luau?raw';
import instances from './runtime/instances.luau?raw';
import services from './runtime/services.luau?raw';
import main from './runtime/main.luau?raw';
import type { Wire } from './wire';

type Vec = [number, number, number];
export interface VmModule {
  cwrap(name: string, ret: string | null, args: string[]): (...a: unknown[]) => unknown;
  onSync?: (vm: number, op: string, payload: string) => string;
}

/** What a script did that the page has to carry out. */
export type HostOp =
  | { op: 'out'; level: 'print' | 'warn' | 'error' | 'info'; text: string; script: string; trace: string }
  | { op: 'new'; id: string; cls: string; name: string; parent: string; p: Record<string, Wire>; a: Record<string, Wire> | []; t: string[] }
  | { op: 'set'; id: string; p: Record<string, Wire> }
  | { op: 'parent'; id: string; parent: string }
  | { op: 'name'; id: string; name: string }
  | { op: 'destroy'; id: string }
  | { op: 'attr'; id: string; k: string; v: Wire }
  | { op: 'tag'; id: string; tag: string; on: boolean }
  | { op: 'phys'; id: string; k: 'vel' | 'avel' | 'imp' | 'aimp'; v: [number, number, number] }
  | { op: 'hum'; id: string; k: 'jump' | 'moveTo' | 'move'; v?: [number, number, number] }
  | { op: 'teleport' | 'died'; id: string }
  | { op: 'spawned'; id: string; player: string }
  | { op: 'remote'; id: string; to: string; a: Wire[]; n: number }
  | { op: 'invoke'; id: string; to: string; call: number; a: Wire[]; n: number }
  | { op: 'reply'; call: number; to: string; ok: boolean; a: Wire[]; n: number }
  | { op: 'terrain'; id: string; k: string; m?: string; c?: number[]; s?: number[]; p?: number[]; r?: number; h?: number; at?: Vec; n?: Vec; runs?: [string, number, number][] }
  | { op: 'group'; k: 'add' | 'set'; a: string; b?: string; v?: boolean }
  | { op: 'sound'; id: string; k: 'play' | 'stop'; v: string }
  | { op: 'track'; id: string; k: 'play' | 'stop' | 'set'; model: string; clip: string; at: number; loop: boolean; weight: number; fade: number; priority: number }
  | { op: 'action'; name: string; on: boolean; button?: boolean; title?: string }
  | { op: 'tool'; id: string; k: string }
  | { op: 'kick'; id: string; v: string }
  | { op: 'notify'; title: string; text: string; t: number }
  | { op: 'focus' | 'blur'; id: string };

const handlers = new Map<number, (op: string, value: unknown) => unknown>();
let loading: Promise<VmModule> | null = null;

/** Loads the VM once. Tests pass the bytes; the browser fetches them. */
export function loadVmModule(wasmBinary?: Uint8Array): Promise<VmModule> {
  loading ??= (async () => {
    const opts: Record<string, unknown> = {};
    if (wasmBinary) opts.wasmBinary = wasmBinary;
    else {
      const url = (await import('@/luau-wasm/luau-vm.wasm?url')).default;
      opts.locateFile = () => url;
    }
    const m = (await createLuauVm(opts)) as VmModule;
    m.onSync = (vm, op, payload) => {
      try { return JSON.stringify(handlers.get(vm)?.(op, JSON.parse(payload)) ?? null); } catch (e) { console.error('Preview host call failed', op, e); return 'null'; }
    };
    return m;
  })();
  return loading;
}

export class LuauVm {
  private ptr: number;
  private call_; private result_; private out_; private clear_; private free_; private memory_;

  constructor(m: VmModule, sync: (op: string, value: never) => unknown, limits = { budgetMs: 1500, memoryMb: 160 }) {
    this.call_ = m.cwrap('vm_call', 'number', ['number', 'string', 'string']);
    this.result_ = m.cwrap('vm_result', 'string', ['number']);
    this.out_ = m.cwrap('vm_out', 'string', ['number']);
    this.clear_ = m.cwrap('vm_out_clear', null, ['number']);
    this.free_ = m.cwrap('vm_free', null, ['number']);
    this.memory_ = m.cwrap('vm_memory', 'number', ['number']);
    this.ptr = m.cwrap('vm_new', 'number', [])() as number;
    handlers.set(this.ptr, sync as (op: string, value: unknown) => unknown);
    m.cwrap('vm_set_limits', null, ['number', 'number', 'number'])(this.ptr, limits.budgetMs, limits.memoryMb);
    const prelude = m.cwrap('vm_prelude', 'number', ['number', 'string', 'string']);
    for (const [name, src] of [['types', types], ['instances', instances], ['services', services], ['main', main]] as const) {
      if (prelude(this.ptr, src, '=' + name)) throw new Error(`The play-test runtime failed to start (${name}): ${this.result_(this.ptr) as string}`);
    }
  }

  /** Runs one runtime operation. A failure here is a fault in StudioR, not in the user's script. */
  call(op: string, payload: unknown): string {
    const failed = this.call_(this.ptr, op, JSON.stringify(payload));
    const r = this.result_(this.ptr) as string;
    if (failed) throw new Error(`Play-test runtime error in ${op}: ${r}`);
    return r;
  }
  drain(): HostOp[] {
    const text = this.out_(this.ptr) as string;
    if (!text) return [];
    this.clear_(this.ptr);
    return text.split('\n').filter(Boolean).map((l) => JSON.parse(l) as HostOp);
  }
  get memory() { return this.memory_(this.ptr) as number; }
  free() { handlers.delete(this.ptr); this.free_(this.ptr); this.ptr = 0; }
}
