import * as M from '../../shared/cframe';
import type { Tree } from '../tree';
import type { CFrameArray as CF, PropValue } from '../values/types';

/** A joint between two parts. Animations turn the movable ones; the rest hold on. */
export interface Joint { id: string; name: string; a: string; b: string; c0: CF; c1: CF; moves: boolean }
const MOVES = new Set(['Motor6D', 'Motor', 'AnimationConstraint']);
const HOLDS = new Set(['Weld', 'WeldConstraint', 'Snap', 'ManualWeld', 'RigidConstraint']);
const ref = (p: PropValue | null) => (p?.t === 'Ref' ? p.v : null), cf = (p: PropValue | null): CF => (p?.t === 'CFrame' ? p.v : M.identity());

export function jointsOf(tree: Tree, model: string): Joint[] {
  const out: Joint[] = [];
  for (const n of tree.walk(model)) {
    const moves = MOVES.has(n.cls);
    if (!moves && !HOLDS.has(n.cls)) continue;
    if (n.cls === 'AnimationConstraint' || n.cls === 'RigidConstraint') {
      const a = tree.get(ref(tree.prop(n.id, 'Attachment0')) ?? ''), b = tree.get(ref(tree.prop(n.id, 'Attachment1')) ?? '');
      if (a?.parent && b?.parent) out.push({ id: n.id, name: n.name, a: a.parent, b: b.parent, c0: cf(tree.prop(a.id, 'CFrame')), c1: cf(tree.prop(b.id, 'CFrame')), moves });
    } else {
      const a = ref(tree.prop(n.id, 'Part0')), b = ref(tree.prop(n.id, 'Part1'));
      if (a && b && tree.get(a) && tree.get(b)) out.push({ id: n.id, name: n.name, a, b, c0: cf(tree.prop(n.id, 'C0')), c1: cf(tree.prop(n.id, 'C1')), moves });
    }
  }
  return out;
}
/** The part everything else hangs from: HumanoidRootPart, the PrimaryPart, or whichever part no joint moves. */
export function rootOf(tree: Tree, model: string, joints: Joint[]): string | null {
  const named = tree.children(model).find((c) => c.name === 'HumanoidRootPart'), moved = new Set(joints.map((j) => j.b));
  return named?.id ?? joints.map((j) => j.a).find((a) => !moved.has(a)) ?? ref(tree.prop(model, 'PrimaryPart')) ?? joints[0]?.a ?? null;
}
/**
 * Where every part goes. `turn` gives a joint's movement (Roblox calls it Transform), or null to leave the joint as it was built.
 * A moving joint puts part b at a × C0 × Transform × C1⁻¹, as Roblox documents.
 */
export function solve(joints: Joint[], root: string, rest: (id: string) => CF, turn: (j: Joint) => CF | null): Map<string, CF> {
  const out = new Map<string, CF>([[root, rest(root)]]), by = new Map<string, Joint[]>();
  for (const j of joints) for (const e of [j.a, j.b]) { const l = by.get(e); if (l) l.push(j); else by.set(e, [j]); }
  const todo = [root];
  for (let p = todo.pop(); p; p = todo.pop()) for (const j of by.get(p) ?? []) {
    const q = j.a === p ? j.b : j.a;
    if (out.has(q)) continue;
    const t = j.moves ? turn(j) : null, step = t ? M.mul(M.mul(j.c0, t), M.inverse(j.c1)) : M.mul(M.inverse(rest(j.a)), rest(j.b));
    out.set(q, M.mul(out.get(p)!, j.a === p ? step : M.inverse(step)));
    todo.push(q);
  }
  return out;
}
