import { describe, expect, it } from 'vitest';
import { humanoid, humanoid15 } from '@/ai/kits/build';
import { useClip } from '@/editor/use-clip';
import { Editor } from '@/editor/editor';
import { addPreset, ease, newClip, PRESETS, type Preset, readClip, sample, setPose, turnOf } from '@/scene/anim/clip';
import { jointsOf, rootOf, solve } from '@/scene/anim/rig';
import { exportPlace } from '@/scene/serialization';
import { load } from '../helpers';
import type { CFrameArray as CF, Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';

const LOOK = { skin: [245, 205, 48] as Vec3, shirt: [52, 120, 200] as Vec3, legs: [60, 70, 90] as Vec3 };
const rig = (make = humanoid15) => { const ed = new Editor(), id = make(ed.doc, ed.doc.service('Workspace')!.id, 'Rig', M.fromOrientation([10, 3, 5], [0, 0.7, 0]), LOOK); return { ed, doc: ed.doc, id }; };
const near = (a: CF, b: CF) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

describe('rigs and animation clips', () => {
  it('puts every part back where it was built when no joint is turned', () => {
    for (const make of [humanoid, humanoid15]) {
      const { doc, id } = rig(make), joints = jointsOf(doc, id), rest = (p: string) => doc.prop(p, 'CFrame')!.v as CF, got = solve(joints, rootOf(doc, id, joints)!, rest, () => M.identity());
      expect(got.size).toBe(make === humanoid ? 9 : 18);
      for (const [p, c] of got) expect(near(c, rest(p))).toBeLessThan(1e-5);
    }
  });
  it('carries the hand and the lower arm along with the shoulder', () => {
    const { doc, id } = rig(), joints = jointsOf(doc, id), part = (n: string) => doc.childNamed(id, n)!.id, rest = (p: string) => doc.prop(p, 'CFrame')!.v as CF;
    const got = solve(joints, part('HumanoidRootPart'), rest, (j) => (j.name === 'RightShoulder' ? turnOf(90) : null)), local = M.mul(M.inverse(rest(part('HumanoidRootPart'))), got.get(part('RightHand'))!);
    // The arm hung 1.5 below the shoulder at height 0.6; turned a quarter forward it points along −Z.
    expect(M.pos(local).map((v) => Math.round(v * 100) / 100)).toEqual([1.5, 0.6, -1.5]);
  });
  it('blends between keyframes, holds the ends, and follows the easing', () => {
    const { doc, id } = rig(), joints = jointsOf(doc, id), head = doc.childNamed(id, 'Head')!.id, clip = newClip(doc, 'Nod');
    setPose(doc, clip, 0, joints, head, turnOf(0), [0, 0]); setPose(doc, clip, 1, joints, head, turnOf(60), [0, 0]);
    const at = (t: number) => Math.round((Math.asin(sample(readClip(doc, clip)!, t).get('Head')![10]) * 180) / Math.PI);
    expect([at(0), at(0.5), at(1), at(5)]).toEqual([0, 30, 60, 60]);
    expect([ease(0.5, 1, 0), ease(0.5, 3, 0), ease(0.5, 3, 2), ease(1, 4, 1), ease(1, 2, 1)].map((x) => Math.round(x * 1000) / 1000)).toEqual([0, 0.125, 0.5, 1, 1]);
    // Roblox needs the whole chain above a posed part.
    const key = doc.children(clip)[0]!;
    expect([...doc.walk(key.id)].slice(1).map((n) => [n.name, doc.prop(n.id, 'Weight')!.v])).toEqual([['HumanoidRootPart', 0], ['LowerTorso', 0], ['UpperTorso', 0], ['Head', 1]]);
  });
  it('makes every ready-made movement on both bodies and keeps it through a file', () => {
    for (const make of [humanoid, humanoid15]) for (const p of Object.keys(PRESETS) as Preset[]) {
      const { doc, id } = rig(make), clip = addPreset(doc, p, jointsOf(doc, id)), a = readClip(doc, clip)!, back = load(exportPlace(doc, 'rbxl').bytes).doc, b = readClip(back, [...back.walk()].find((n) => n.cls === 'KeyframeSequence')!.id)!;
      expect(a.length).toBeGreaterThan(0.4);
      expect(b.keys.map((k) => [Math.round(k.t * 1e4), k.poses.length])).toEqual(a.keys.map((k) => [Math.round(k.t * 1e4), k.poses.length]));
    }
  });
  it('poses a limb by dragging in one undo step, without touching the model', () => {
    const { ed, doc, id } = rig(), before = JSON.stringify(doc.need(id)), arm = doc.childNamed(id, 'RightUpperArm')!, built = arm.props.CFrame;
    ed.select([id]);
    ed.setStage('animate');
    const a = ed.anim!;
    a.setClip(newClip(doc, 'Point'));
    const depth = doc.undoDepth, want = M.mul(a.tree.prop(arm.id, 'CFrame')!.v as CF, turnOf(20));
    for (const k of [5, 10, 20]) a.key(arm.id, a.turnFor(arm.id, M.mul(built!.v as CF, turnOf(k))), depth);
    expect(doc.undoDepth).toBe(depth + 1);
    expect(near(M.withPos(a.tree.prop(arm.id, 'CFrame')!.v as CF, [0, 0, 0]), M.withPos(want, [0, 0, 0]))).toBeLessThan(1e-4);
    expect(doc.need(arm.id).props.CFrame).toBe(built);
    expect(JSON.stringify(doc.need(id))).toBe(before);
    doc.undo();
    expect(readClip(doc, a.clip!)!.keys).toHaveLength(0);
  });
  it('names a clip for a model or for every player and adds the scripts once', () => {
    const { doc, id } = rig(), clip = addPreset(doc, 'Wave', jointsOf(doc, id));
    useClip(doc, clip, 'IdleClip', { model: id }); useClip(doc, clip, 'WalkClip', 'players');
    expect(doc.need(id).attrs.IdleClip?.v).toBe('Wave');
    expect(doc.need(id).tags).toContain('Animated');
    expect([...doc.walk()].filter((n) => n.name === 'Clips' || n.name === 'PlayClips')).toHaveLength(2);
  });
});
