import type { SceneDoc } from '@/scene/doc';
import { type Clip, clipsIn, FRAME, readClip, sample, setPose, toFrame, wrap } from '@/scene/anim/clip';
import { type Joint, jointsOf, rootOf, solve } from '@/scene/anim/rig';
import type { Tree } from '@/scene/tree';
import { type CFrameArray as CF, pv, type Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import type { Editor } from './editor';

/** The document with a model shown in a pose. The document itself keeps the model as it was built. */
export class PosedTree implements Tree {
  pose = new Map<string, CF>();
  constructor(private doc: SceneDoc) {}
  get(id: string) { return this.doc.get(id); }
  children(id: string) { return this.doc.children(id); }
  walk(id?: string) { return this.doc.walk(id); }
  service(cls: string) { return this.doc.service(cls); }
  prop(id: string, name: string) { const p = name === 'CFrame' ? this.pose.get(id) : undefined; return p ? pv('CFrame', p) : this.doc.prop(id, name); }
}

/** What the animation editor is working on: a rig, a clip, a moment. */
export class AnimateStage {
  model: string | null = null;
  clip: string | null = null;
  time = 0;
  playing = false;
  easing: [number, number] = [0, 0];
  joints: Joint[] = [];
  root: string | null = null;
  readonly tree: PosedTree;
  onPose: (touched: Set<string>) => void = () => {};
  private last = 0;
  constructor(private ed: Editor) { this.tree = new PosedTree(ed.doc); this.pick(ed.selection[0] ?? null); }

  static rigs(doc: SceneDoc) { return [...doc.walk()].filter((n) => n.cls === 'Model' && doc.children(n.id).length && jointsOf(doc, n.id).some((j) => j.moves)); }
  /** Uses the model that holds this instance, or the first one with joints. */
  pick(id: string | null) {
    const { doc } = this.ed;
    let found: string | null = null;
    for (let n = id ? doc.get(id) : undefined; n; n = n.parent ? doc.get(n.parent) : undefined) if (n.cls === 'Model' && jointsOf(doc, n.id).some((j) => j.moves)) { found = n.id; break; }
    this.model = found ?? this.model ?? AnimateStage.rigs(doc).find((n) => doc.isAncestor(doc.service('Workspace')!.id, n.id))?.id ?? null;
    this.refresh();
  }
  setClip(id: string | null) { this.clip = id; this.time = 0; this.playing = false; this.refresh(); }
  data(): Clip | null { return this.clip ? readClip(this.ed.doc, this.clip) : null; }
  /** Reads the rig and clip again after a change, and shows the pose for the current time. */
  refresh() {
    const { doc } = this.ed;
    if (this.model && !doc.has(this.model)) this.model = null;
    if (this.clip && !doc.has(this.clip)) this.clip = null;
    this.clip ??= clipsIn(doc)[0]?.id ?? null;
    this.joints = this.model ? jointsOf(doc, this.model) : [];
    this.root = this.model ? rootOf(doc, this.model, this.joints) : null;
    this.show();
  }
  show(extra?: Map<string, CF>) {
    const { doc } = this.ed, clip = this.data(), before = this.tree.pose, turns = clip ? sample(clip, wrap(clip, this.time, this.playing && clip.loop)) : new Map<string, CF>();
    const rest = (id: string) => (doc.prop(id, 'CFrame')?.v as CF | undefined) ?? M.identity();
    this.tree.pose = this.root ? solve(this.joints, this.root, rest, (j) => extra?.get(j.b) ?? turns.get(doc.need(j.b).name) ?? (clip ? M.identity() : null)) : new Map();
    this.onPose(new Set([...before.keys(), ...this.tree.pose.keys()]));
  }
  seek(t: number) { this.time = toFrame(t); this.playing = false; this.show(); this.ed.bump(); }
  tick(now: number) {
    if (!this.playing) { this.last = now; return; }
    const c = this.data(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!c || c.length <= 0) { this.playing = false; return; }
    this.time += dt;
    if (this.time >= c.length) { if (c.loop) this.time %= c.length; else { this.time = c.length; this.playing = false; } }
    this.show();
    this.ed.bump();
  }
  joint(part: string) { return this.joints.find((j) => j.moves && j.b === part) ?? null; }
  /** The nearest part up the chain that a joint moves, so tapping an eye turns the head. */
  limb(part: string): string | null {
    const seen = new Set<string>();
    for (let p: string | null = part; p && !seen.has(p); ) { if (this.joint(p)) return p; seen.add(p); p = this.joints.find((j) => j.b === p)?.a ?? null; }
    return null;
  }
  turn(part: string): CF { const c = this.data(); return (c && sample(c, this.time).get(this.ed.doc.need(part).name)) ?? M.identity(); }
  pivot(part: string): Vec3 { const j = this.joint(part)!; return M.pos(M.mul(this.tree.prop(j.a, 'CFrame')!.v as CF, j.c0)); }
  /** The joint movement that would put a part at this place. */
  turnFor(part: string, world: CF): CF { const j = this.joint(part)!; return M.mul(M.mul(M.inverse(M.mul(this.tree.prop(j.a, 'CFrame')!.v as CF, j.c0)), world), j.c1); }
  /** Keys a joint at the current time. A drag passes the undo depth it began at, so it undoes in one step. */
  key(part: string, turn: CF, depth?: number) {
    if (!this.clip) return;
    const { doc } = this.ed, { clip } = this;
    doc.transact('Pose', () => setPose(doc, clip, toFrame(this.time), this.joints, part, turn, this.easing));
    if (depth !== undefined) doc.mergeLast(depth);
    this.show();
  }
  /** Holds every joint as it looks now, so later keys do not disturb this moment. */
  keyAll() {
    const c = this.data(), { doc } = this.ed;
    if (!c) return;
    const at = toFrame(this.time), now = sample(c, this.time);
    doc.transact('Key everything', () => { for (const j of this.joints) if (j.moves) setPose(doc, c.id, at, this.joints, j.b, now.get(doc.need(j.b).name) ?? M.identity(), this.easing); });
    this.show();
  }
  copyKey(from: number, to: number) {
    const c = this.data(), { doc } = this.ed;
    if (!c) return;
    const got = sample(c, from);
    doc.transact('Copy keyframe', () => { for (const j of this.joints) { const v = j.moves && got.get(doc.need(j.b).name); if (v) setPose(doc, c.id, to, this.joints, j.b, v, this.easing); } });
    this.seek(to);
  }
  removeKey(id: string) { this.ed.doc.transact('Delete keyframe', () => this.ed.doc.remove(id)); this.show(); }
  moveKey(id: string, t: number, depth: number) {
    const at = toFrame(t), c = this.data();
    if (!c || c.keys.some((k) => k.id !== id && Math.abs(k.t - at) < FRAME / 2)) return;
    this.ed.doc.transact('Move keyframe', () => this.ed.doc.setProp(id, 'Time', pv('float', Math.round(at * 1e4) / 1e4)));
    this.ed.doc.mergeLast(depth);
    this.time = at;
    this.show();
  }
}
