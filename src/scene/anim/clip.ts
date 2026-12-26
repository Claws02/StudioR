import * as M from '../../shared/cframe';
import type { SceneDoc } from '../doc';
import type { Tree } from '../tree';
import { type CFrameArray as CF, pv } from '../values/types';
import type { Joint } from './rig';

/** Animations as Roblox stores them: KeyframeSequence > Keyframe > Pose, one Pose per part, nested the way the rig is. */
export interface KeyPose { id: string; part: string; cf: CF; style: number; dir: number; weight: number }
export interface Key { id: string; t: number; poses: KeyPose[]; marker?: string }
export interface Clip { id: string; name: string; loop: boolean; length: number; keys: Key[] }

export function readClip(tree: Tree, id: string): Clip | null {
  const n = tree.get(id);
  if (n?.cls !== 'KeyframeSequence') return null;
  const num = (i: string, k: string, d: number) => { const v = tree.prop(i, k)?.v; return typeof v === 'number' ? v : d; };
  const keys = tree.children(id).filter((k) => k.cls === 'Keyframe').map((k): Key => {
    const poses: KeyPose[] = [], down = (p: string) => { for (const c of tree.children(p)) if (c.cls === 'Pose') { const v = tree.prop(c.id, 'CFrame'); poses.push({ id: c.id, part: c.name, cf: v?.t === 'CFrame' ? v.v : M.identity(), style: num(c.id, 'EasingStyle', 0), dir: num(c.id, 'EasingDirection', 0), weight: num(c.id, 'Weight', 1) }); down(c.id); } };
    down(k.id);
    const m = tree.children(k.id).find((c) => c.cls === 'KeyframeMarker');
    return { id: k.id, t: num(k.id, 'Time', 0), poses, ...(m ? { marker: m.name } : {}) };
  }).sort((a, b) => a.t - b.t);
  return { id, name: n.name, loop: tree.prop(id, 'Loop')?.v !== false, length: keys.at(-1)?.t ?? 0, keys };
}

/** PoseEasingStyle: 0 Linear, 1 Constant, 2 Elastic, 3 Cubic, 4 Bounce, 5 CubicV2. PoseEasingDirection: 0 In, 1 Out, 2 InOut. */
export function ease(k: number, style: number, dir: number): number {
  if (style === 0) return k;
  if (style === 1) return k >= 1 ? 1 : 0;
  const bounce = (x: number) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; };
  const into = (x: number) => (style === 4 ? 1 - bounce(1 - x) : style === 2 ? (x <= 0 ? 0 : x >= 1 ? 1 : -(2 ** (10 * x - 10)) * Math.sin((x * 10 - 10.75) * ((2 * Math.PI) / 3))) : x * x * x);
  return dir === 0 ? into(k) : dir === 1 ? 1 - into(1 - k) : k < 0.5 ? into(k * 2) / 2 : 1 - into((1 - k) * 2) / 2;
}
/** Every part's movement at a time. */
export function sample(clip: Clip, t: number): Map<string, CF> {
  const out = new Map<string, CF>(), parts = new Set(clip.keys.flatMap((k) => k.poses.filter((p) => p.weight > 0).map((p) => p.part)));
  for (const part of parts) {
    let a: [number, KeyPose] | null = null, b: [number, KeyPose] | null = null;
    for (const k of clip.keys) { const p = k.poses.find((x) => x.part === part && x.weight > 0); if (!p) continue; if (k.t <= t + 1e-6) a = [k.t, p]; else { b = [k.t, p]; break; } }
    if (!a && b) out.set(part, b[1].cf);
    else if (a && !b) out.set(part, a[1].cf);
    else if (a && b) out.set(part, M.lerp(a[1].cf, b[1].cf, ease((t - a[0]) / (b[0] - a[0]), a[1].style, a[1].dir)));
  }
  return out;
}
export const wrap = (clip: Clip, t: number, loop = clip.loop) => (clip.length <= 0 ? 0 : loop ? ((t % clip.length) + clip.length) % clip.length : Math.min(t, clip.length));

// ------------------------------------------------------------ editing
export const clipsIn = (doc: SceneDoc) => [...doc.walk()].filter((n) => n.cls === 'KeyframeSequence');
/** Where StudioR keeps a game's animations, so scripts on every device can read them. */
export function clipFolder(doc: SceneDoc): string {
  const rs = doc.service('ReplicatedStorage')?.id ?? doc.create('ReplicatedStorage', 'root');
  return doc.children(rs).find((c) => c.name === 'Animations' && c.cls === 'Folder')?.id ?? doc.create('Folder', rs, { name: 'Animations' });
}
export function newClip(doc: SceneDoc, name: string, loop = true, priority = 2): string {
  const folder = clipFolder(doc), used = new Set(doc.children(folder).map((c) => c.name));
  let n = name;
  for (let i = 2; used.has(n); i++) n = `${name} ${i}`;
  return doc.create('KeyframeSequence', folder, { name: n, props: { Loop: pv('bool', loop), Priority: pv('token', priority) } });
}
export const FRAME = 1 / 30;
export const toFrame = (t: number) => Math.round(Math.max(0, t) / FRAME) * FRAME;
export function keyAt(doc: SceneDoc, clip: string, t: number, make = false): string | null {
  const c = readClip(doc, clip), hit = c?.keys.find((k) => Math.abs(k.t - t) < FRAME / 2);
  if (hit) return hit.id;
  return make ? doc.create('Keyframe', clip, { props: { Time: pv('float', Math.round(t * 1e4) / 1e4) } }) : null;
}
/** Stores a joint's movement in the keyframe at a time. Parents get weightless poses, because Roblox needs the whole chain. */
export function setPose(doc: SceneDoc, clip: string, t: number, joints: Joint[], part: string, cf: CF, easing?: [number, number]) {
  const key = keyAt(doc, clip, t, true)!, chain: string[] = [part], seen = new Set(chain);
  for (let j = joints.find((x) => x.moves && x.b === part); j && !seen.has(j.a); j = joints.find((x) => x.moves && x.b === j!.a)) { chain.unshift(j.a); seen.add(j.a); }
  let at = key;
  for (const p of chain) {
    const name = doc.need(p).name, last = p === part;
    at = doc.children(at).find((c) => c.cls === 'Pose' && c.name === name)?.id ?? doc.create('Pose', at, { name, props: last ? {} : { Weight: pv('float', 0) } });
  }
  doc.setProps(at, { CFrame: pv('CFrame', M.roundCF(cf)), Weight: pv('float', 1), ...(easing ? { EasingStyle: pv('token', easing[0]), EasingDirection: pv('token', easing[1]) } : {}) });
}
/** Ready-made movements, written for whichever rig is open. Angles in degrees: forward and back, twist, sideways. */
export type Preset = 'Walk' | 'Run' | 'Idle' | 'Wave' | 'Jump' | 'Attack' | 'Cheer';
type Turn = [string, number, number?, number?];
const both = (k: number, a: number): Turn[] => [['LeftHip', a * k], ['RightHip', -a * k], ['LeftShoulder', -a * 0.8 * k], ['RightShoulder', a * 0.8 * k]];
export const PRESETS: Record<Preset, { loop: boolean; keys: [number, Turn[]][] }> = {
  Walk: { loop: true, keys: [[0, [...both(1, 32), ['LeftKnee', 0], ['RightKnee', -14], ['LeftElbow', 8], ['RightElbow', 18]]], [0.25, [...both(0, 0), ['LeftKnee', -4], ['RightKnee', -36]]], [0.5, [...both(-1, 32), ['LeftKnee', -14], ['RightKnee', 0], ['LeftElbow', 18], ['RightElbow', 8]]], [0.75, [...both(0, 0), ['LeftKnee', -36], ['RightKnee', -4]]], [1, [...both(1, 32), ['LeftKnee', 0], ['RightKnee', -14], ['LeftElbow', 8], ['RightElbow', 18]]]] },
  Run: { loop: true, keys: [[0, [...both(1, 52), ['LeftKnee', -6], ['RightKnee', -50], ['LeftElbow', 70], ['RightElbow', 80], ['Waist', -8]]], [0.15, [...both(0, 0), ['LeftKnee', -10], ['RightKnee', -85]]], [0.3, [...both(-1, 52), ['LeftKnee', -50], ['RightKnee', -6], ['LeftElbow', 80], ['RightElbow', 70], ['Waist', -8]]], [0.45, [...both(0, 0), ['LeftKnee', -85], ['RightKnee', -10]]], [0.6, [...both(1, 52), ['LeftKnee', -6], ['RightKnee', -50], ['LeftElbow', 70], ['RightElbow', 80], ['Waist', -8]]]] },
  Idle: { loop: true, keys: [[0, [['Neck', 0], ['LeftShoulder', 0, 0, -3], ['RightShoulder', 0, 0, 3]]], [1.2, [['Neck', 3], ['LeftShoulder', 3, 0, -6], ['RightShoulder', 3, 0, 6]]], [2.4, [['Neck', 0], ['LeftShoulder', 0, 0, -3], ['RightShoulder', 0, 0, 3]]]] },
  Wave: { loop: false, keys: [[0, [['RightShoulder', 0], ['RightElbow', 0], ['Neck', 0]]], [0.3, [['RightShoulder', 0, 0, 155], ['RightElbow', 0], ['Neck', 0, 0, -8]]], [0.5, [['RightShoulder', 0, 0, 175]]], [0.7, [['RightShoulder', 0, 0, 145]]], [0.9, [['RightShoulder', 0, 0, 175]]], [1.1, [['RightShoulder', 0, 0, 145], ['Neck', 0, 0, -8]]], [1.4, [['RightShoulder', 0], ['Neck', 0]]]] },
  Jump: { loop: false, keys: [[0, [['LeftHip', 0], ['RightHip', 0], ['LeftShoulder', 0], ['RightShoulder', 0]]], [0.12, [['LeftHip', 40], ['RightHip', 40], ['LeftKnee', -70], ['RightKnee', -70], ['LeftShoulder', -35], ['RightShoulder', -35]]], [0.3, [['LeftHip', -8], ['RightHip', 12], ['LeftKnee', 0], ['RightKnee', -20], ['LeftShoulder', 165], ['RightShoulder', 165]]], [0.7, [['LeftHip', 0], ['RightHip', 0], ['LeftKnee', 0], ['RightKnee', 0], ['LeftShoulder', 0], ['RightShoulder', 0]]]] },
  Attack: { loop: false, keys: [[0, [['RightShoulder', 0], ['Waist', 0], ['RightElbow', 0]]], [0.18, [['RightShoulder', 165], ['Waist', 0, -25], ['RightElbow', 35]]], [0.3, [['RightShoulder', 35], ['Waist', -10, 25], ['RightElbow', 5]]], [0.6, [['RightShoulder', 0], ['Waist', 0], ['RightElbow', 0]]]] },
  Cheer: { loop: true, keys: [[0, [['LeftShoulder', 160, 0, -15], ['RightShoulder', 160, 0, 15], ['Neck', 10]]], [0.25, [['LeftShoulder', 175, 0, -28], ['RightShoulder', 175, 0, 28], ['Neck', 18]]], [0.5, [['LeftShoulder', 160, 0, -15], ['RightShoulder', 160, 0, 15], ['Neck', 10]]]] },
};
const plain = (s: string) => s.replace(/\s/g, '');
export const turnOf = (x: number, y = 0, z = 0) => M.mul(M.mul(M.axisAngle([0, 0, 1], (z * Math.PI) / 180), M.axisAngle([1, 0, 0], (x * Math.PI) / 180)), M.axisAngle([0, 1, 0], (y * Math.PI) / 180));
export function addPreset(doc: SceneDoc, preset: Preset, joints: Joint[]): string {
  const p = PRESETS[preset], id = newClip(doc, preset, p.loop, preset === 'Idle' ? 0 : preset === 'Walk' || preset === 'Run' ? 1 : 2), by = new Map(joints.filter((j) => j.moves).map((j) => [plain(j.name), j]));
  for (const [t, turns] of p.keys) for (const [name, x, y, z] of turns) { const j = by.get(name); if (j) setPose(doc, id, t, joints, j.b, turnOf(x, y, z), [0, 0]); }
  if (!readClip(doc, id)!.keys.length) throw new Error('This model has no shoulders or hips to move. Press + to key its own joints instead.');
  return id;
}
