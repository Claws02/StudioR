import type { SceneDoc } from '@/scene/doc';
import { classExists, defaultValue, enumItems, enumNames, isCreatable, isService, propsOf, superclassOf } from '@/scene/reflection';
import { type LiveNode, LiveTree } from '@/scene/tree';
import { BRICK_COLORS } from '@/scene/values/tables';
import { type CFrameArray, type Props, pv, type Vec3 } from '@/scene/values/types';
import { materialIndex, TERRAIN_MATERIALS, Voxels } from '@/scene/terrain/voxels';
import { meshVoxels } from '@/scene/terrain/mesh';
import * as M from '@/shared/cframe';
import members from './members.json';
import { findPath } from './pathfind';
import { type Character, initPhysics, Physics, type QueryFilter, type StepResult } from './physics';
import { type HostOp, loadVmModule, LuauVm } from './vm';
import { fromWire, toWire, type Wire } from './wire';

export interface OutLine { level: 'print' | 'warn' | 'error' | 'info'; text: string; script: string; trace: string; side: 'server' | 'client'; at: number }
export interface PlayInput { type: 'Keyboard' | 'MouseButton1' | 'MouseButton2' | 'MouseMovement' | 'Touch' | 'MouseWheel'; state: 'Begin' | 'Change' | 'End'; key?: string; x?: number; y?: number; gui?: boolean }

/** What the page around a play-test provides. Everything has a quiet default, so the engine also runs without a screen. */
export interface PlayHost {
  out(line: OutLine): void;
  store: { get(key: string): unknown; set(key: string, v: unknown): void; remove(key: string): void; list(prefix: string): [string, unknown][] };
  view?: {
    size(): [number, number];
    /** A ray through a screen point, in world space. */
    ray(x: number, y: number): { o: Vec3; d: Vec3 };
    project(p: Vec3): [x: number, y: number, depth: number, visible: boolean];
    gui(id: string): [x: number, y: number, w: number, h: number];
    camera(): CFrameArray;
  };
  event?(op: HostOp): void;
}
export interface PlayOptions { touch?: boolean; playerName?: string; seed?: number; wasm?: Uint8Array; runOnly?: boolean }

export interface Track { id: string; model: string; clip: string; at: number; loop: boolean; weight: number; fade: number; priority: number; since: number; ending: number | null }
const JOINT_KEYS = ['Transform', 'C0', 'C1'], JOINTED = new Set(['Motor6D', 'Motor', 'AnimationConstraint']);

const SERVICES = [
  'Workspace', 'Players', 'Lighting', 'ReplicatedFirst', 'ReplicatedStorage', 'ServerScriptService', 'ServerStorage', 'StarterGui', 'StarterPack', 'StarterPlayer', 'Teams', 'SoundService', 'RunService', 'UserInputService',
  'ContextActionService', 'TweenService', 'Debris', 'CollectionService', 'HttpService', 'DataStoreService', 'PhysicsService', 'PathfindingService', 'MarketplaceService', 'BadgeService', 'ContentProvider', 'ProximityPromptService', 'TextChatService', 'GuiService',
  'TeleportService', 'MessagingService', 'TextService', 'LocalizationService', 'Chat', 'Stats',
];
const HIDDEN = new Set(['ServerScriptService', 'ServerStorage']);
const CLIENT_OWNED = new Set(['WalkSpeed', 'JumpPower', 'JumpHeight', 'UseJumpPower', 'AutoRotate', 'PlatformStand', 'HipHeight', 'MaxSlopeAngle']);
const WORLD_OPS = new Set(['ray', 'box', 'ball', 'overlap', 'voxels', 'path']);
export const STEP = 1 / 60;

const classCache = new Map<string, unknown>();
/** What the runtime needs to know about a class, from the same database the file formats use. */
function classInfo(cls: string) {
  if (!classExists(cls)) return null;
  const hit = classCache.get(cls);
  if (hit) return hit;
  const chain: string[] = [];
  for (let c: string | null = cls; c; c = superclassOf(c)) chain.push(c);
  if (!chain.includes('Instance')) chain.push('Instance');
  const props: Record<string, [string, boolean]> = {}, defaults: Record<string, Wire> = {};
  for (const p of propsOf(cls)) {
    if (!p.scriptable) continue;
    props[p.name] = [p.enumName ? `token:${p.enumName}` : p.type, p.readOnly];
    const d = defaultValue(cls, p.name), w = d && toWire(d, p.enumName);
    if (w) defaults[p.name] = w;
  }
  const list = members as unknown as Record<string, [string[], string[]]>;
  const info = { chain, props, defaults, methods: chain.flatMap((c) => list[c]?.[0] ?? []), events: chain.flatMap((c) => list[c]?.[1] ?? []), creatable: isCreatable(cls) && !isService(cls) };
  classCache.set(cls, info);
  return info;
}
const wireProps = (n: { cls: string; props: Readonly<Props> }) => {
  const out: Record<string, Wire> = {};
  const known = new Map(propsOf(n.cls).map((p) => [p.name, p]));
  for (const [k, v] of Object.entries(n.props)) { const w = toWire(v, known.get(k)?.enumName); if (w) out[k] = w; }
  return out;
};

/**
 * One play-test: a server Luau VM, a client Luau VM, the instances each can see, and the physics between them.
 * It approximates Roblox. docs/compatibility/preview.md lists what is emulated and what differs.
 */
export class PlaySession {
  readonly serverTree: LiveTree;
  readonly clientTree: LiveTree;
  private server!: LuauVm;
  private client: LuauVm | null = null;
  physics!: Physics;
  readonly voxels: Voxels;
  terrainVersion = 0;
  private terrainId = '';
  playerId = '';
  private toClient: HostOp[] = [];
  private mail: (() => void)[] = [];
  private last: StepResult = { move: [], touch: [], hum: [] };
  private control: Vec3 = [0, 0, 0];
  private wantJump = false;
  private scripted = 0;
  private lag = 0;
  time = 0;
  /** Joints a player's own scripts have turned, and the animations playing right now. */
  readonly liveJoints = new Set<string>();
  readonly tracks = new Map<string, Track>();
  readonly output: OutLine[] = [];
  readonly counts = { print: 0, warn: 0, error: 0, info: 0 };

  private constructor(private doc: SceneDoc, private host: PlayHost, private opts: PlayOptions) {
    this.serverTree = new LiveTree(doc.meta.name);
    this.clientTree = new LiveTree(doc.meta.name);
    const t = [...doc.walk()].find((n) => n.cls === 'Terrain');
    this.voxels = Voxels.fromProps(t?.props ?? {});
  }

  static async start(doc: SceneDoc, host: PlayHost, opts: PlayOptions = {}): Promise<PlaySession> {
    const s = new PlaySession(doc, host, opts);
    const [m] = await Promise.all([loadVmModule(opts.wasm), initPhysics()]);
    s.physics = new Physics(s.serverTree);
    s.physics.onSeat = (c, seat) => s.seated(c, seat);
    s.server = new LuauVm(m, (op, v) => s.sync(true, op, v));
    const enums = Object.fromEntries(enumNames().map((n) => [n, enumItems(n)]));
    const init = { enums, bricks: BRICK_COLORS, touch: !!opts.touch, seed: opts.seed ?? Math.floor(Math.random() * 1e9) };
    s.server.call('init', { ...init, server: true });
    if (!opts.runOnly) {
      s.client = new LuauVm(m, (op, v) => s.sync(false, op, v));
      s.client.call('init', { ...init, server: false });
    }
    s.build();
    return s;
  }

  // ------------------------------------------------------------ starting
  private build() {
    const nodes: HostOp[] = [];
    const push = (id: string, cls: string, name: string, parent: string, p: Record<string, Wire>, a: Record<string, Wire> = {}, t: string[] = []) => { nodes.push({ op: 'new', id, cls, name, parent, p, a, t }); };
    for (const n of this.doc.walk()) {
      if (n.id === 'root') continue;
      if (!classExists(n.cls)) continue;
      const a: Record<string, Wire> = {};
      for (const [k, v] of Object.entries(n.attrs)) { const w = toWire(v); if (w) a[k] = w; }
      push(n.id, n.cls, n.name, n.parent!, wireProps(n), a, [...n.tags]);
    }
    const have = new Map(this.doc.children('root').map((c) => [c.cls, c.id]));
    for (const c of SERVICES) if (!have.has(c)) { push('svc' + c, c, c, 'root', {}); have.set(c, 'svc' + c); }
    const kids = (id: string) => (this.doc.has(id) ? this.doc.children(id) : []);
    const sp = have.get('StarterPlayer')!;
    for (const c of ['StarterPlayerScripts', 'StarterCharacterScripts']) if (!kids(sp).some((k) => k.cls === c)) push('svc' + c, c, c, sp, {});
    const ws = have.get('Workspace')!;
    if (!kids(ws).some((k) => k.cls === 'Camera')) push('svcCamera', 'Camera', 'Camera', ws, {});
    const terrain = kids(ws).find((k) => k.cls === 'Terrain');
    if (!terrain) push('svcTerrain', 'Terrain', 'Terrain', ws, {});
    this.terrainId = terrain?.id ?? 'svcTerrain';

    for (const o of nodes) this.apply(this.serverTree, o);
    this.server.call('load', { name: this.doc.meta.name, nodes });
    if (this.client) {
      const seen = nodes.filter((o) => o.op === 'new' && !HIDDEN.has(this.serverTree.top(o.id)?.cls ?? '')).map((o) => this.publicOp(o));
      for (const o of seen) this.apply(this.clientTree, o);
      this.client.call('load', { name: this.doc.meta.name, nodes: seen });
    }
    this.remeshTerrain();
    this.pushPhysics();
    this.last = this.physics.step(STEP); // settle colliders so the first scripts can raycast
    this.server.call('start', {});
    this.fromServer();
    if (this.client) {
      this.playerId = this.server.call('join', { name: this.opts.playerName ?? 'Player1', userId: 1 });
      this.fromServer();
      this.flushToClient();
      this.client.call('join', { id: this.playerId });
      this.fromClient();
    }
  }
  /** What a client is told about an instance: never the source of a server script. */
  private publicOp(o: HostOp): HostOp {
    if (o.op === 'new' && o.cls === 'Script' && o.p.Source && (o.p.RunContext?.[2] ?? 0) !== 2) { const p = { ...o.p }; delete p.Source; return { ...o, p }; }
    return o;
  }

  // ------------------------------------------------------------ applying what scripts did
  private moved = new Set<string>();
  private apply(t: LiveTree, o: HostOp) {
    switch (o.op) {
      case 'new': {
        if (t.get(o.id)) return;
        const props: Props = {}, attrs: Props = {};
        for (const [k, w] of Object.entries(o.p)) { const v = fromWire(w, o.cls, k); if (v) props[k] = v; }
        for (const [k, w] of Object.entries(o.a)) { const v = fromWire(w as Wire, '', ''); if (v) attrs[k] = v; }
        t.add({ id: o.id, cls: o.cls, name: o.name, parent: o.parent || null, children: [], props, attrs, tags: [...o.t] } satisfies LiveNode);
        break;
      }
      case 'set': {
        const n = t.get(o.id);
        if (!n) return;
        for (const [k, w] of Object.entries(o.p)) t.set(o.id, k, fromWire(w, n.cls, k));
        if (t === this.serverTree) { if (Object.keys(o.p).every((k) => k === 'CFrame')) this.moved.add(o.id); else this.moved.delete(o.id); }
        break;
      }
      case 'parent': t.setParent(o.id, o.parent || null); break;
      case 'name': { const n = t.get(o.id); if (n) { n.name = o.name; t.touched.add(o.id); t.structural = true; } break; }
      case 'destroy': if (t.get(o.id)) t.remove(o.id); break;
      case 'attr': { const n = t.get(o.id); if (n) { const v = fromWire(o.v, '', ''); if (v) n.attrs[o.k] = v; else delete n.attrs[o.k]; } break; }
      case 'tag': { const n = t.get(o.id); if (n) n.tags = o.on ? [...new Set([...n.tags, o.tag])] : n.tags.filter((x) => x !== o.tag); }
    }
  }
  private visible(id: string) { const top = this.serverTree.top(id); return !!top && !HIDDEN.has(top.cls); }
  private pushPhysics() {
    const { touched, removed } = this.serverTree.drain();
    this.physics.changed(touched, removed, this.moved);
    this.moved.clear();
  }

  private fromServer() {
    for (const o of this.server.drain()) {
      switch (o.op) {
        case 'out': this.print(o, 'server'); break;
        case 'track': this.track(o); break;
        case 'new': case 'set': case 'name': case 'attr': case 'tag': {
          // Transform never leaves the machine that set it, on Roblox or here.
          if (o.op === 'set' && o.p.Transform) { const { Transform: _, ...p } = o.p; if (!Object.keys(p).length) break; o.p = p; }
          this.apply(this.serverTree, o);
          if (this.client && this.visible(o.id)) this.toClient.push(this.publicOp(o));
          break;
        }
        case 'destroy': {
          const known = this.clientTree.get(o.id);
          this.apply(this.serverTree, o);
          if (known) this.toClient.push(o);
          break;
        }
        case 'parent': {
          this.apply(this.serverTree, o);
          if (!this.client) break;
          const see = !!o.parent && this.visible(o.id), had = this.clientTree.get(o.id) || this.toClient.some((x) => x.op === 'new' && x.id === o.id);
          if (see && had) this.toClient.push(o);
          else if (see) for (const n of this.serverTree.walk(o.id)) this.toClient.push(this.publicOp(this.describe(n)));
          else if (had) this.toClient.push(o.parent ? { op: 'destroy', id: o.id } : o);
          break;
        }
        case 'phys': this.pushPhysics(); this.physics.poke(o.id, o.k, o.v); break;
        case 'hum': this.humanoid(o); break;
        case 'died': this.pushPhysics(); this.physics.die(o.id); break;
        case 'terrain': this.editTerrain(o); break;
        case 'group': this.physics.setGroup(o.a, o.k === 'set' ? o.b : undefined, o.v); break;
        case 'remote': if (this.client && (o.to === 'all' || o.to === this.playerId)) this.mail.push(() => this.client!.call('remote', { id: o.id, a: o.a, n: o.n })); break;
        case 'invoke': this.mail.push(() => this.client?.call('invoke', { id: o.id, call: o.call, a: o.a, n: o.n, from: 'server' })); break;
        case 'reply': this.mail.push(() => this.client?.call('reply', { call: o.call, ok: o.ok, a: o.a, n: o.n })); break;
        case 'spawned': this.host.event?.(o); break;
        default: this.host.event?.(o);
      }
    }
  }
  private describe(n: LiveNode): HostOp {
    const a: Record<string, Wire> = {};
    for (const [k, v] of Object.entries(n.attrs)) { const w = toWire(v); if (w) a[k] = w; }
    return { op: 'new', id: n.id, cls: n.cls, name: n.name, parent: n.parent ?? '', p: wireProps(n), a, t: n.tags };
  }
  private flushToClient() {
    if (!this.client || !this.toClient.length) return;
    const ops = this.toClient;
    this.toClient = [];
    for (const o of ops) this.apply(this.clientTree, o);
    this.client.call('apply', { ops });
    this.fromClient();
  }

  private fromClient() {
    if (!this.client) return;
    for (const o of this.client.drain()) {
      switch (o.op) {
        case 'out': this.print(o, 'client'); break;
        case 'new': case 'parent': case 'name': case 'attr': case 'tag': case 'destroy': this.apply(this.clientTree, o); break;
        case 'track': this.track(o); break;
        case 'set': {
          this.apply(this.clientTree, o);
          if (JOINT_KEYS.some((k) => o.p[k]) && JOINTED.has(this.clientTree.get(o.id)?.cls ?? '')) this.liveJoints.add(o.id);
          // A player's own device moves their character, so these reach the real one.
          const c = this.character();
          if (!c) break;
          if (o.id === c.humanoid) { for (const [k, w] of Object.entries(o.p)) if (CLIENT_OWNED.has(k)) this.serverTree.set(o.id, k, fromWire(w, 'Humanoid', k)); }
          else if (o.id === c.root) for (const k of ['CFrame', 'Anchored']) if (o.p[k]) { this.serverTree.set(o.id, k, fromWire(o.p[k]!, 'Part', k)); if (k === 'CFrame' && !o.p.Anchored) this.moved.add(o.id); }
          break;
        }
        case 'phys': { const c = this.character(); if (c?.limbs.has(o.id)) this.physics.poke(o.id, o.k, o.v); break; }
        case 'hum': if (this.character()?.humanoid === o.id) this.humanoid(o); break;
        case 'remote': this.mail.push(() => this.server.call('remote', { id: o.id, a: o.a, n: o.n, from: this.playerId })); break;
        case 'invoke': this.mail.push(() => this.server.call('invoke', { id: o.id, call: o.call, a: o.a, n: o.n, from: this.playerId })); break;
        case 'reply': this.mail.push(() => this.server.call('reply', { call: o.call, ok: o.ok, a: o.a, n: o.n })); break;
        case 'tool': this.server.call('act', { id: o.id, k: o.k, player: this.playerId }); break;
        case 'died': case 'teleport': case 'spawned': break;
        default: this.host.event?.(o);
      }
    }
  }
  private track(o: Extract<HostOp, { op: 'track' }>) {
    const had = this.tracks.get(o.id);
    if (o.k === 'stop') { if (had) { had.ending = this.time; had.fade = o.fade; } return; }
    this.tracks.set(o.id, { id: o.id, model: o.model, clip: o.clip, at: o.at, loop: o.loop, weight: o.weight, fade: o.k === 'play' ? o.fade : (had?.fade ?? 0), priority: o.priority, since: o.k === 'play' ? this.time : (had?.since ?? this.time), ending: null });
  }
  private print(o: Extract<HostOp, { op: 'out' }>, side: 'server' | 'client') {
    const line: OutLine = { level: o.level, text: o.text, script: o.script, trace: o.trace, side, at: this.time };
    this.counts[o.level]++;
    this.output.push(line);
    if (this.output.length > 2000) this.output.splice(0, 500);
    this.host.out(line);
  }

  // ------------------------------------------------------------ the player
  /** The character the player controls right now. */
  character(): Character | null {
    const ch = this.serverTree.get(this.playerId)?.props.Character;
    return ch?.t === 'Ref' && ch.v ? this.physics.characterOf(ch.v) : null;
  }
  private humanoid(o: Extract<HostOp, { op: 'hum' }>) {
    this.pushPhysics();
    this.physics.rebuild();
    const c = this.physics.characters.get(o.id);
    if (!c) return;
    if (o.k === 'jump') c.jump = true;
    else if (o.k === 'moveTo') { c.goal = o.v!; c.goalAge = 0; }
    else { c.move = o.v!; c.goal = null; if (c === this.character()) this.scripted = 3; }
  }
  /** Joystick or WASD, already turned to world directions. */
  move(dir: Vec3) { this.control = dir; }
  jump() { this.wantJump = true; }
  input(d: PlayInput) { if (this.client) { this.client.call('input', d); this.fromClient(); } }
  action(name: string, state: 'Begin' | 'End') { this.client?.call('action', { name, state }); this.fromClient(); }
  gui(id: string, k: string, extra: Record<string, unknown> = {}) { this.client?.call('gui', { id, k, ...extra }); this.fromClient(); }
  /** Clicks a ClickDetector or fires a ProximityPrompt for the player, on the server and on their screen. */
  act(id: string, k: string) {
    const d = { id, k, player: this.playerId };
    this.server.call('act', d);
    this.fromServer();
    if (this.client && this.clientTree.get(id)) { this.client.call('act', d); this.fromClient(); }
  }
  equip(tool: string) {
    const c = this.character();
    if (!c) return;
    this.server.call('act', { id: tool, k: 'equip', player: this.playerId });
    this.fromServer();
    this.flushToClient();
    this.client?.call('act', { id: tool, k: this.serverTree.get(tool)?.parent === c.model ? 'Equipped' : 'Unequipped', player: this.playerId });
    this.fromClient();
  }
  private seated(c: Character, seat: string | null) {
    const id = seat ?? c.seat!;
    this.mail.push(() => {
      const d = { hum: c.humanoid, seat: id, on: !!seat };
      this.server.call('seat', d);
      this.client?.call('seat', d);
    });
  }
  /** The methods and events the preview has code for. */
  coverage(): { methods: Record<string, string[]>; events: string[] } { return JSON.parse(this.server.call('coverage', {})) as { methods: Record<string, string[]>; events: string[] }; }
  /** Runs a line from the console. */
  eval(code: string, side: 'server' | 'client' = 'server'): string {
    const vm = side === 'server' ? this.server : this.client;
    if (!vm) return 'There is no client in this run';
    const r = vm.call('eval', { code });
    this.fromServer(); this.flushToClient(); this.fromClient();
    return r;
  }

  // ------------------------------------------------------------ time
  /** Advances real time, in fixed steps. Returns how many steps ran. */
  advance(seconds: number, max = 4): number {
    this.lag = Math.min(this.lag + seconds, STEP * max);
    let n = 0;
    while (this.lag >= STEP) { this.lag -= STEP; this.step(); n++; }
    return n;
  }
  step() {
    const { move, touch, hum } = this.last;
    this.time += STEP;
    const frame = { dt: STEP, move, touch, hum };
    const mail = this.mail;
    this.mail = [];
    for (const m of mail) m();
    this.fromServer(); this.flushToClient(); this.fromClient();
    if (this.client) {
      const cam = this.host.view?.camera();
      this.client.call('step', { ...frame, ...(cam ? { cam } : {}) });
      this.fromClient();
    }
    this.server.call('step', frame);
    this.fromServer();
    this.flushToClient();
    const c = this.character();
    if (c && !c.dead) {
      if (this.scripted > 0) this.scripted--; else c.move = this.control;
      if (this.wantJump) c.jump = true;
      const seat = c.seat && this.serverTree.get(c.seat);
      if (seat && seat.cls === 'VehicleSeat') {
        const f = M.unrotate(this.serverTree.prop(seat.id, 'CFrame')!.v as CFrameArray, this.control);
        this.server.call('drive', { id: seat.id, t: Math.round(-f[2] * 100) / 100, s: Math.round(f[0] * 100) / 100 });
        this.fromServer();
      }
    }
    this.wantJump = false;
    this.pushPhysics();
    this.last = this.physics.step(STEP);
    for (const m of this.last.move) {
      const n = this.clientTree.get(m[0] as string);
      if (n) this.clientTree.set(n.id, 'CFrame', pv('CFrame', m.slice(1, 13) as CFrameArray));
    }
    if (this.physics.fallen.length) {
      const ids = this.physics.fallen.splice(0).filter((id) => this.serverTree.get(id));
      if (ids.length) this.server.call('fell', { ids });
    }
    this.serverTree.touched.clear();
  }
  /** Runs without waiting for the clock, for tests and the QA agent. */
  run(seconds: number) { for (let i = 0; i < Math.round(seconds / STEP); i++) this.step(); }

  // ------------------------------------------------------------ terrain
  private terrainDirty = false;
  private editTerrain(o: Extract<HostOp, { op: 'terrain' }>) {
    const m = o.m ?? 'Air';
    if (o.k === 'block') this.voxels.fillBlock(o.c as CFrameArray, o.s as Vec3, m);
    else if (o.k === 'ball') this.voxels.fillBall(o.p as Vec3, o.r!, m);
    else if (o.k === 'cyl') this.voxels.fillCylinder(o.c as CFrameArray, o.h!, o.r!, m);
    else if (o.k === 'wedge') this.voxels.fillWedge(o.c as CFrameArray, o.s as Vec3, m);
    else if (o.k === 'voxels') {
      const [ax, ay, az] = o.at!, [nx, , nz] = o.n!;
      let i = 0;
      for (const [name, fill, count] of o.runs!) { const mat = materialIndex(name); for (let k = 0; k < count; k++, i++) this.voxels.set(ax + (i % nx), ay + Math.floor(i / (nx * nz)), az + (Math.floor(i / nx) % nz), mat, Math.round(fill * 255)); }
    } else this.voxels.clear();
    if (!this.terrainDirty) { this.terrainDirty = true; this.mail.push(() => { if (this.terrainDirty) { this.terrainDirty = false; this.remeshTerrain(); } }); }
  }
  private remeshTerrain() {
    this.terrainVersion++;
    this.physics.setTerrain(this.terrainId, meshVoxels(this.voxels, { water: false }).map((m) => ({ vertices: m.positions, indices: m.indices })));
  }

  // ------------------------------------------------------------ questions scripts ask mid-line
  private sync(server: boolean, op: string, v: unknown): unknown {
    const q = v as Record<string, unknown> & QueryFilter;
    if (server && WORLD_OPS.has(op)) this.catchUp();
    switch (op) {
      case 'class': return classInfo(v as string);
      case 'isService': return isService(v as string);
      case 'ray': return this.physics.ray(q.o as Vec3, q.d as Vec3, q) ?? {};
      case 'box': return this.physics.box(q.c as CFrameArray, q.s as Vec3, q);
      case 'ball': return this.physics.ball(q.p as Vec3, q.r as number, q);
      case 'overlap': return this.physics.overlap(q.id as string, q);
      case 'path': return { points: findPath(this.physics, q.a as Vec3, q.b as Vec3, { radius: q.radius as number, height: q.height as number, jump: q.jump as boolean }) };
      case 'group': return this.physics.groupsCollide((v as string[])[0]!, (v as string[])[1]!);
      case 'groupKnown': return this.physics.hasGroup(v as string);
      case 'store': return server ? this.store(q as unknown as StoreCall) : {};
      case 'voxels': {
        const [ax, ay, az] = q.at as Vec3, [nx, ny, nz] = q.n as Vec3, out: (string | number)[] = [];
        for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const [m2, occ] = this.voxels.get(ax + x, ay + y, az + z); out.push(TERRAIN_MATERIALS[m2]!, occ / 255); }
        return out;
      }
      case 'view': return this.host.view?.size() ?? [1024, 768];
      case 'gui': return this.host.view?.gui(v as string) ?? [0, 0, 100, 100];
      case 'project': return this.host.view?.project(v as Vec3) ?? [0, 0, 0, false];
      case 'mouse': {
        const r = this.host.view?.ray(q.x as number, q.y as number) ?? { o: [0, 50, 0] as Vec3, d: [0, -1, 0] as Vec3 };
        const me = this.character()?.model;
        const h = this.physics.ray(r.o, M.scale(r.d, 1000), { exclude: true, ids: me ? [me] : [] });
        return { o: r.o, d: r.d, p: h?.p ?? M.add(r.o, M.scale(r.d, 1000)), ...(h ? { id: h.id } : {}) };
      }
      default: return null;
    }
  }
  /** Applies what the server script has done so far this frame, so its next question sees it. */
  private catchUp() {
    this.fromServer();
    if (this.terrainDirty) { this.terrainDirty = false; this.remeshTerrain(); }
    this.pushPhysics();
    this.physics.refresh();
  }
  private store(q: StoreCall) {
    const s = this.host.store, at = `${q.name}/${q.key ?? ''}`;
    if (q.op === 'get') return { v: s.get(at) };
    if (q.op === 'set') { s.set(at, q.v); return {}; }
    if (q.op === 'remove') { s.remove(at); return {}; }
    const list = s.list(`${q.name}/`).filter((e): e is [string, number] => typeof e[1] === 'number').sort((a, b) => (q.v?.asc ? a[1] - b[1] : b[1] - a[1]));
    return { v: list.slice(0, q.v?.n ?? 50).map(([k, value]) => ({ key: k.slice(q.name.length + 1), value })) };
  }

  get memory() { return (this.server.memory + (this.client?.memory ?? 0)) / 1048576; }
  stop() {
    try { this.server.call('close', {}); this.fromServer(); } catch { /* the session ends either way */ }
    this.server.free();
    this.client?.free();
    this.physics.free();
  }
}
interface StoreCall { op: 'get' | 'set' | 'remove' | 'sorted'; name: string; key?: string; v?: { asc?: boolean; n?: number } }

export function memoryStore(data = new Map<string, unknown>()): PlayHost['store'] {
  return { get: (k) => data.get(k), set: (k, v) => { data.set(k, v); }, remove: (k) => { data.delete(k); }, list: (p) => [...data].filter(([k]) => k.startsWith(p)) };
}
