import { type Clip, readClip, sample, wrap } from '@/scene/anim/clip';
import { type Joint, jointsOf, rootOf, solve } from '@/scene/anim/rig';
import { type CFrameArray as CF, pv } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import type { PlaySession } from './session';

const turnX = (a: number) => M.axisAngle([1, 0, 0], a);
/** Stands in for Roblox's own Animate script, whose clips live on Roblox's servers. */
function stock(name: string, s: { time: number; speed: number; grounded: boolean; seat: boolean; holding: boolean }): CF | null {
  const n = name.replace(/\s/g, ''), left = n.startsWith('Left'), pace = Math.min(1, s.speed / 14), w = s.time * (7 + s.speed * 0.28) + (left ? Math.PI : 0), still = pace < 0.05;
  if (n === 'RightShoulder' && s.holding) return turnX(Math.PI / 2);
  if (n.endsWith('Shoulder')) return turnX(s.seat ? 0.5 : !s.grounded ? 2.7 : still ? Math.sin(s.time * 1.6) * 0.04 : Math.sin(w) * 0.85 * pace);
  if (n.endsWith('Hip')) return turnX(s.seat ? Math.PI / 2 : !s.grounded ? (left ? 0.5 : -0.1) : Math.sin(w + Math.PI) * 0.75 * pace);
  if (n.endsWith('Knee')) return turnX(s.seat ? -Math.PI / 2 : !s.grounded ? (left ? -0.9 : -0.2) : -Math.max(0, Math.sin(w + Math.PI + 1.9)) * 1.05 * pace);
  if (n.endsWith('Elbow') && !(s.holding && !left)) return turnX(s.grounded && !still ? 0.35 * pace : 0.06);
  return null;
}

/** Turns joints into part positions on the player's screen. Physics never sees this, the same as on Roblox. */
export class Poser {
  private clips = new Map<string, { clip: Clip | null; at: number }>();
  constructor(private s: PlaySession) {}
  private clip(id: string) { const had = this.clips.get(id); if (had && this.s.time - had.at < 1) return had.clip; const clip = readClip(this.s.clientTree, id); this.clips.set(id, { clip, at: this.s.time }); return clip; }
  update(): number {
    const { s } = this, t = s.clientTree, models = new Set<string>(), me = s.character();
    for (const j of s.liveJoints) { let n = t.get(j); while (n && n.cls !== 'Model') n = n.parent ? t.get(n.parent) : undefined; if (n) models.add(n.id); else if (!t.get(j)) s.liveJoints.delete(j); }
    for (const a of s.tracks.values()) if (t.get(a.model)) models.add(a.model);
    if (me) models.add(me.model);
    let moved = 0;
    for (const model of models) {
      const c = s.physics.characterOf(model);
      if (c?.dead) continue;
      const joints = jointsOf(t, model), root = rootOf(t, model, joints), turns = new Map<string, CF>();
      if (!root || !s.serverTree.get(root)) continue;
      for (const a of [...s.tracks.values()].filter((x) => x.model === model).sort((x, y) => x.priority - y.priority)) {
        const clip = this.clip(a.clip);
        if (!clip) continue;
        const age = s.time - a.since, k = a.ending !== null ? Math.max(0, 1 - (s.time - a.ending) / Math.max(a.fade, 0.001)) : a.fade > 0 ? Math.min(1, age / a.fade) : 1;
        for (const [part, cf] of sample(clip, wrap(clip, a.at, a.loop))) turns.set(part, M.lerp(turns.get(part) ?? M.identity(), cf, k * a.weight));
        if (a.ending !== null && k <= 0) s.tracks.delete(a.id);
      }
      const holding = !!me && c === me && t.children(model).some((x) => x.cls === 'Tool' && t.childNamed(x.id, 'Handle')), rest = (id: string) => (s.serverTree.prop(id, 'CFrame')?.v as CF | undefined) ?? M.identity();
      const turn = (j: Joint): CF | null => {
        const own = turns.get(t.get(j.b)?.name ?? '');
        if (own) return own;
        if (s.liveJoints.has(j.id)) return (t.prop(j.id, 'Transform')?.v as CF | undefined) ?? M.identity();
        return c && c === me ? stock(j.name, { time: s.time, speed: c.speed, grounded: c.grounded, seat: !!c.seat, holding }) : null;
      };
      for (const [id, cf] of solve(joints, root, rest, turn)) if (id !== root) { t.set(id, 'CFrame', pv('CFrame', cf)); moved++; }
    }
    return moved;
  }
}
