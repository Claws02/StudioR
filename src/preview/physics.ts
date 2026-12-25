import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, ImpulseJoint, RigidBody, World } from '@dimforge/rapier3d-compat';
import { isA } from '@/scene/reflection';
import type { LiveTree } from '@/scene/tree';
import type { CFrameArray as CF, Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import { MATERIAL_PHYSICS } from './materials';

/** Limbs reach a little past their size, so standing on something counts as touching it. */
const TOUCH_MARGIN = 0.12;
const v = (p: Vec3) => ({ x: p[0], y: p[1], z: p[2] });
const a3 = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z];

interface Assembly { body: RigidBody; root: string; parts: Map<string, { local: CF; collider: Collider }>; anchored: boolean; group: number }

export interface Character {
  model: string;
  humanoid: string;
  root: string;
  body: RigidBody;
  capsule: Collider;
  /** Every part that moves with the character, relative to its root part. */
  limbs: Map<string, { local: CF; collider: Collider }>;
  feet: number;
  vy: number;
  grounded: boolean;
  move: Vec3;
  goal: Vec3 | null;
  goalAge: number;
  facing: number;
  speed: number;
  jump: boolean;
  jumping: boolean;
  dead: boolean;
  seat: string | null;
  seatCooldown: number;
  climbing: boolean;
  carried: Vec3;
  impulse: Vec3;
}

export interface QueryFilter { ids?: string[]; exclude?: boolean; solid?: boolean }
export interface RayHit { id: string; p: Vec3; n: Vec3; t: number }
export interface StepResult {
  /** id, CFrame, velocity */
  move: (string | number)[][];
  touch: [began: boolean, a: string, b: string][];
  hum: { id: string; d: Vec3; g: boolean; s: number; reached?: boolean; fell?: boolean }[];
}

const pair = (a: string, b: string) => `${a}|${b}`;
const JOINTS = ['Weld', 'WeldConstraint', 'Motor6D', 'Motor', 'Snap', 'ManualWeld', 'RigidConstraint'];
const HINGES = ['HingeConstraint', 'BallSocketConstraint', 'RopeConstraint', 'RodConstraint', 'SpringConstraint', 'PrismaticConstraint', 'CylindricalConstraint', 'UniversalConstraint'];
const FORCES = ['AlignPosition', 'AlignOrientation', 'LinearVelocity', 'AngularVelocity', 'VectorForce', 'Torque', 'BodyVelocity', 'BodyPosition', 'BodyGyro', 'BodyForce', 'BodyAngularVelocity', 'BodyThrust'];

export const initPhysics = () => RAPIER.init();

/**
 * Rigid-body physics for the play-test, using Rapier. Units are studs and Roblox's own gravity number.
 * It is not Roblox's solver: the same scene will settle differently in detail.
 */
export class Physics {
  readonly world: World;
  private events = new RAPIER.EventQueue(true);
  private asm = new Map<string, Assembly>();
  private owner = new Map<number, string>();
  readonly characters = new Map<string, Character>();
  private limbOf = new Map<string, Character>();
  private links = new Map<string, Set<string>>();
  /** Pairs a NoCollisionConstraint keeps from touching. */
  private passes = new Set<string>();
  private hooks: RAPIER.PhysicsHooks = {
    filterContactPair: (a, b) => (this.passes.has(pair(this.owner.get(a) ?? '', this.owner.get(b) ?? '')) ? null : RAPIER.SolverFlags.COMPUTE_IMPULSE),
    filterIntersectionPair: () => true,
  };
  private jointIds = new Map<string, [string, string]>();
  private constraints = new Map<string, ImpulseJoint>();
  private forces = new Set<string>();
  private dirty = new Set<string>();
  private dirtyConstraints = new Set<string>();
  private walker;
  private touching = new Map<string, number>();
  private groups: string[] = ['Default'];
  private apart = new Set<string>();
  private terrain: Collider[] = [];
  private lastSent = new Map<string, string>();
  gravity = 196.2;
  fallHeight = -500;
  time = 0;

  constructor(private tree: LiveTree) {
    this.world = new RAPIER.World({ x: 0, y: -this.gravity, z: 0 });
    this.world.lengthUnit = 3.5;
    this.walker = this.world.createCharacterController(0.05);
    this.walker.setUp({ x: 0, y: 1, z: 0 });
    this.walker.enableAutostep(2.1, 0.4, true);
    this.walker.enableSnapToGround(0.6);
    this.walker.setApplyImpulsesToDynamicBodies(true);
    this.walker.setCharacterMass(14);
  }
  free() { this.events.free(); this.world.free(); }

  // ------------------------------------------------------------ reading properties
  private p<T>(id: string, name: string): T | undefined { return this.tree.prop(id, name)?.v as T | undefined; }
  private cf(id: string): CF { return this.p<CF>(id, 'CFrame') ?? M.identity(); }
  private size(id: string): Vec3 { return this.p<Vec3>(id, 'Size') ?? [4, 1.2, 2]; }
  private isPart(id: string) { const n = this.tree.get(id); return !!n && n.cls !== 'Terrain' && isA(n.cls, 'BasePart'); }
  private inWorld(id: string) { return this.tree.top(id)?.cls === 'Workspace'; }

  // ------------------------------------------------------------ keeping up with the tree
  /** Call with everything scripts changed. `moved` parts were only given a new CFrame. */
  changed(ids: Iterable<string>, removed: Iterable<string>, moved: ReadonlySet<string>) {
    for (const id of removed) { this.forget(id); }
    for (const id of ids) {
      const n = this.tree.get(id);
      if (!n) continue;
      if (this.isPart(id)) {
        if (moved.has(id)) this.teleportPart(id); else this.dirty.add(id);
      } else if (JOINTS.includes(n.cls) || n.cls === 'NoCollisionConstraint') this.linkJoint(id);
      else if (HINGES.includes(n.cls)) this.dirtyConstraints.add(id);
      else if (FORCES.includes(n.cls)) { if (this.inWorld(id)) this.forces.add(id); else this.forces.delete(id); }
      else if (n.cls === 'Humanoid') { const m = n.parent; if (m) for (const c of this.tree.children(m)) if (this.isPart(c.id)) this.dirty.add(c.id); }
      else if (n.cls === 'Workspace') { this.gravity = this.p<number>(id, 'Gravity') ?? 196.2; this.fallHeight = this.p<number>(id, 'FallenPartsDestroyHeight') ?? -500; this.world.gravity = { x: 0, y: -this.gravity, z: 0 }; }
    }
  }
  private forget(id: string) {
    if (this.jointIds.has(id)) this.unlink(id);
    this.forces.delete(id);
    const c = this.constraints.get(id);
    if (c) { this.world.removeImpulseJoint(c, true); this.constraints.delete(id); }
    if (this.asm.has(id) || this.limbOf.has(id)) this.dirty.add(id);
    const ch = this.characters.get(id);
    if (ch) this.dropCharacter(ch);
  }
  private linkJoint(id: string) {
    this.unlink(id);
    const n = this.tree.get(id)!;
    const a = this.p<string>(id, 'Part0') ?? (n.cls === 'RigidConstraint' ? this.tree.get(this.p<string>(id, 'Attachment0') ?? '')?.parent : null);
    const b = this.p<string>(id, 'Part1') ?? (n.cls === 'RigidConstraint' ? this.tree.get(this.p<string>(id, 'Attachment1') ?? '')?.parent : null);
    if (!a || !b || this.p(id, 'Enabled') === false || !this.inWorld(id)) return;
    this.jointIds.set(id, [a, b]);
    if (n.cls === 'NoCollisionConstraint') { this.passes.add(pair(a, b)).add(pair(b, a)); this.dirty.add(a).add(b); return; }
    for (const [x, y] of [[a, id], [b, id]] as const) (this.links.get(x) ?? this.links.set(x, new Set()).get(x)!).add(y);
    this.dirty.add(a).add(b);
  }
  private unlink(id: string) {
    const j = this.jointIds.get(id);
    if (!j) return;
    this.jointIds.delete(id);
    this.passes.delete(pair(j[0], j[1])); this.passes.delete(pair(j[1], j[0]));
    for (const p of j) { this.links.get(p)?.delete(id); this.dirty.add(p); }
  }

  /** Every part joined to this one, with each part's place relative to the first. */
  private connected(start: string): Map<string, CF> {
    const out = new Map<string, CF>([[start, M.identity()]]);
    const queue = [start];
    while (queue.length) {
      const a = queue.pop()!;
      for (const j of this.links.get(a) ?? []) {
        const [p0, p1] = this.jointIds.get(j)!;
        const b = p0 === a ? p1 : p0;
        if (out.has(b) || !this.isPart(b) || !this.inWorld(b)) continue;
        const cls = this.tree.get(j)!.cls;
        let rel: CF;
        if (cls === 'WeldConstraint') rel = M.mul(M.inverse(this.cf(a)), this.cf(b));
        else if (cls === 'RigidConstraint') {
          const x = this.p<CF>(this.p<string>(j, 'Attachment0')!, 'CFrame') ?? M.identity(), y = this.p<CF>(this.p<string>(j, 'Attachment1')!, 'CFrame') ?? M.identity();
          rel = p0 === a ? M.mul(x, M.inverse(y)) : M.mul(y, M.inverse(x));
        } else {
          const c0 = this.p<CF>(j, 'C0') ?? M.identity(), c1 = this.p<CF>(j, 'C1') ?? M.identity();
          rel = p0 === a ? M.mul(c0, M.inverse(c1)) : M.mul(c1, M.inverse(c0));
        }
        out.set(b, M.mul(out.get(a)!, rel));
        queue.push(b);
      }
    }
    return out;
  }

  /** Builds bodies for everything that changed. */
  rebuild() {
    if (this.dirty.size) {
      this.stale = true;
      const todo = new Set(this.dirty);
      this.dirty.clear();
      const velocity = new Map<string, [Vec3, Vec3]>();
      for (const id of [...todo]) {
        const a = this.asm.get(id), c = this.limbOf.get(id);
        if (a) {
          for (const p of a.parts.keys()) { todo.add(p); if (!a.anchored) velocity.set(p, [a3(a.body.linvel()), a3(a.body.angvel())]); }
          this.dropAssembly(a);
        }
        if (c) { for (const p of c.limbs.keys()) todo.add(p); }
      }
      const seen = new Set<string>();
      for (const id of todo) {
        if (seen.has(id) || this.deadRoots.has(id)) continue;
        if (!this.isPart(id) || !this.inWorld(id)) { this.limbOf.delete(id); continue; }
        const group = this.connected(id);
        for (const p of group.keys()) { seen.add(p); const a = this.asm.get(p); if (a) this.dropAssembly(a); }
        const humanoid = [...group.keys()].map((p) => this.humanoidFor(p)).find(Boolean);
        if (humanoid) { this.buildCharacter(humanoid.model, humanoid.humanoid, humanoid.root); continue; }
        this.buildAssembly(id, group, velocity);
      }
    }
    for (const id of this.dirtyConstraints) this.buildConstraint(id);
    this.dirtyConstraints.clear();
  }
  private stale = true;
  /** Makes new and moved shapes visible to queries without letting time pass. */
  refresh() {
    this.rebuild();
    if (!this.stale) return;
    this.stale = false;
    this.world.timestep = 0;
    this.world.step(this.events);
  }
  /** The character a root part belongs to: a model holding both a Humanoid and a HumanoidRootPart. */
  private humanoidFor(part: string) {
    const n = this.tree.get(part)!;
    if (n.name !== 'HumanoidRootPart' || !n.parent) return null;
    const h = this.tree.childOfClass(n.parent, 'Humanoid');
    return h ? { model: n.parent, humanoid: h.id, root: part } : null;
  }
  private dropAssembly(a: Assembly) {
    for (const [id, p] of a.parts) { this.owner.delete(p.collider.handle); this.asm.delete(id); }
    for (const [id, j] of this.constraints) if (j.body1().handle === a.body.handle || j.body2().handle === a.body.handle) { this.constraints.delete(id); this.dirtyConstraints.add(id); }
    this.world.removeRigidBody(a.body);
  }

  private shape(id: string, size: Vec3, grow = 0) {
    const n = this.tree.get(id)!;
    const [x, y, z] = size.map((s) => Math.max(s + grow, 0.02)) as Vec3;
    const D = RAPIER.ColliderDesc;
    const kind = this.p<number>(id, 'Shape');
    let desc, turn: CF | null = null;
    if (n.cls === 'WedgePart' || (n.cls === 'Part' && kind === 3)) desc = D.convexHull(new Float32Array([-x, -y, -z, x, -y, -z, -x, -y, z, x, -y, z, -x, y, z, x, y, z].map((k) => k / 2)));
    else if (n.cls === 'CornerWedgePart' || (n.cls === 'Part' && kind === 4)) desc = D.convexHull(new Float32Array([-x, -y, -z, x, -y, -z, -x, -y, z, x, -y, z, x, y, -z].map((k) => k / 2)));
    else if (n.cls === 'Part' && kind === 0) desc = D.ball(Math.min(x, y, z) / 2);
    else if (n.cls === 'Part' && kind === 2) { desc = D.cylinder(x / 2, Math.min(y, z) / 2); turn = M.axisAngle([0, 0, 1], Math.PI / 2); }
    return { desc: desc ?? D.cuboid(x / 2, y / 2, z / 2), turn };
  }
  private groupBits(id: string): number {
    const g = this.groups.indexOf(this.p<string>(id, 'CollisionGroup') ?? 'Default');
    const i = Math.max(g, 0);
    let mask = 0;
    this.groups.forEach((name, k) => { if (!this.apart.has([this.groups[i], name].sort().join('|'))) mask |= 1 << k; });
    return (((1 << i) & 0xffff) << 16) | (mask & 0xffff);
  }

  private buildAssembly(root: string, group: Map<string, CF>, velocity: Map<string, [Vec3, Vec3]>) {
    const anchored = [...group.keys()].find((p) => this.p<boolean>(p, 'Anchored'));
    const base = anchored ?? root;
    const shift = M.inverse(group.get(base)!);
    const start = this.cf(base);
    const desc = anchored ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic().setCanSleep(true).setCcdEnabled(group.size === 1 && Math.min(...this.size(base)) < 1);
    desc.setTranslation(start[0], start[1], start[2]).setRotation(M.toQuat(start));
    const vel = velocity.get(base);
    if (vel && !anchored) { desc.setLinvel(...vel[0]); desc.setAngvel(v(vel[1])); }
    const body = this.world.createRigidBody(desc);
    const a: Assembly = { body, root: base, parts: new Map(), anchored: !!anchored, group: group.size };
    for (const [id, raw] of group) {
      // Anchored parts keep the place they were given even when a weld says otherwise.
      const local = anchored && this.p<boolean>(id, 'Anchored') ? M.mul(M.inverse(start), this.cf(id)) : M.mul(shift, raw);
      const { desc: d, turn } = this.shape(id, this.size(id));
      const place = turn ? M.mul(local, turn) : local;
      d.setTranslation(place[0], place[1], place[2]).setRotation(M.toQuat(place));
      const mat = MATERIAL_PHYSICS[this.p<number>(id, 'Material') ?? 256] ?? MATERIAL_PHYSICS[256]!;
      const own = this.p<number[] | null>(id, 'CustomPhysicalProperties');
      const [density, friction, bounce] = own ?? mat;
      d.setDensity(this.p<boolean>(id, 'Massless') && group.size > 1 ? 0 : Math.max(density!, 0.01)).setFriction(friction!).setRestitution(bounce!);
      d.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Average);
      d.setSensor(!this.p<boolean>(id, 'CanCollide') && !this.corpse.has(id)).setCollisionGroups(this.groupBits(id)).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      if (this.passes.size) d.setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS);
      const collider = this.world.createCollider(d, body);
      this.owner.set(collider.handle, id);
      a.parts.set(id, { local, collider });
      this.asm.set(id, a);
      if (!anchored || !this.p<boolean>(id, 'Anchored')) { const c = M.mul(start, local); this.tree.nodes.get(id)!.props.CFrame = { t: 'CFrame', v: c }; }
    }
  }

  // ------------------------------------------------------------ characters
  private buildCharacter(model: string, humanoid: string, root: string) {
    const old = this.characters.get(humanoid);
    const group = this.connected(root);
    const start = this.cf(root);
    const hip = this.p<number>(humanoid, 'HipHeight') ?? 0;
    const rootSize = this.size(root);
    const r6 = !!this.tree.childNamed(model, 'Torso');
    const feet = hip > 0 ? hip + rootSize[1] / 2 : r6 ? rootSize[1] * 1.5 : rootSize[1] / 2 + (hip || 0);
    if (old) this.dropCharacter(old);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(start[0], start[1], start[2]));
    const radius = Math.max(Math.min(rootSize[0], 2.2) / 2, 0.3), top = rootSize[1] / 2 + 1.1 * (rootSize[1] / 2);
    const half = Math.max((feet + top) / 2 - radius, 0.05);
    const capsule = this.world.createCollider(RAPIER.ColliderDesc.capsule(half, radius).setTranslation(0, (top - feet) / 2, 0).setCollisionGroups(this.groupBits(root)).setFriction(0), body);
    const c: Character = {
      model, humanoid, root, body, capsule, limbs: new Map(), feet, vy: old?.vy ?? 0, grounded: old?.grounded ?? false, move: old?.move ?? [0, 0, 0], goal: old?.goal ?? null, goalAge: 0,
      facing: Math.atan2(start[5], start[11]), speed: 0, jump: false, jumping: false, dead: old?.dead ?? false, seat: old?.seat ?? null, seatCooldown: 0, climbing: false, carried: [0, 0, 0], impulse: [0, 0, 0],
    };
    for (const [id, local] of group) {
      const { desc, turn } = this.shape(id, this.size(id), id === root ? 0 : TOUCH_MARGIN * 2);
      const place = turn ? M.mul(local, turn) : local;
      desc.setTranslation(place[0], place[1], place[2]).setRotation(M.toQuat(place)).setSensor(true).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS).setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL).setCollisionGroups(this.groupBits(id));
      const collider = this.world.createCollider(desc, body);
      this.owner.set(collider.handle, id);
      c.limbs.set(id, { local, collider });
      this.limbOf.set(id, c);
    }
    this.characters.set(humanoid, c);
  }
  private dropCharacter(c: Character) {
    for (const [id, l] of c.limbs) { this.owner.delete(l.collider.handle); if (this.limbOf.get(id) === c) this.limbOf.delete(id); }
    this.world.removeRigidBody(c.body);
    this.characters.delete(c.humanoid);
  }
  characterOf(model: string) { for (const c of this.characters.values()) if (c.model === model) return c; return null; }

  /** A dead character comes apart: joints are cut and every limb falls. */
  die(humanoid: string) {
    const c = this.characters.get(humanoid);
    if (!c || c.dead) return;
    c.dead = true;
    const limbs = [...c.limbs.keys()];
    this.dropCharacter(c);
    for (const id of limbs) {
      for (const j of [...(this.links.get(id) ?? [])]) this.unlink(j);
      if (id !== c.root) this.dirty.add(id);
    }
    limbs.forEach((id) => this.corpse.add(id));
    this.deadRoots.add(c.root);
  }
  private corpse = new Set<string>();
  private deadRoots = new Set<string>();

  /** A script put a part somewhere. */
  private teleportPart(id: string) {
    this.stale = true;
    const ch = this.limbOf.get(id);
    if (ch) {
      if (id !== ch.root) return;
      const c = this.cf(id);
      ch.body.setTranslation(v(M.pos(c)), true);
      ch.body.setNextKinematicTranslation(v(M.pos(c)));
      ch.facing = Math.atan2(c[5], c[11]);
      ch.vy = 0;
      if (ch.seat) this.unseat(ch);
      this.place(ch);
      return;
    }
    const a = this.asm.get(id);
    if (!a) { this.dirty.add(id); return; }
    if (a.anchored && a.parts.size > 1) { this.dirty.add(id); return; }
    const body = M.mul(this.cf(id), M.inverse(a.parts.get(id)!.local));
    a.body.setTranslation(v(M.pos(body)), true);
    a.body.setRotation(M.toQuat(body), true);
    for (const [p, x] of a.parts) if (p !== id) this.tree.set(p, 'CFrame', { t: 'CFrame', v: M.mul(body, x.local) });
  }

  // ------------------------------------------------------------ constraints and forces
  private buildConstraint(id: string) {
    const old = this.constraints.get(id);
    if (old) { this.world.removeImpulseJoint(old, true); this.constraints.delete(id); }
    const n = this.tree.get(id);
    if (!n || !this.inWorld(id) || this.p(id, 'Enabled') === false) return;
    const at0 = this.p<string>(id, 'Attachment0'), at1 = this.p<string>(id, 'Attachment1');
    const p0 = at0 && this.tree.get(at0)?.parent, p1 = at1 && this.tree.get(at1)?.parent;
    if (!p0 || !p1) return;
    const a = this.asm.get(p0), b = this.asm.get(p1);
    if (!a || !b || a === b || (a.anchored && b.anchored)) return;
    const fa = M.mul(a.parts.get(p0)!.local, this.p<CF>(at0, 'CFrame') ?? M.identity()), fb = M.mul(b.parts.get(p1)!.local, this.p<CF>(at1, 'CFrame') ?? M.identity());
    const J = RAPIER.JointData, A = v(M.pos(fa)), B = v(M.pos(fb));
    const X = (c: CF) => v([c[3], c[6], c[9]]);
    let data;
    switch (n.cls) {
      case 'HingeConstraint': case 'UniversalConstraint': data = n.cls === 'HingeConstraint' ? J.revoluteWithAxes(A, B, X(fa), X(fb)) : J.spherical(A, B); break;
      case 'BallSocketConstraint': data = J.spherical(A, B); break;
      case 'RopeConstraint': data = J.rope(this.p<number>(id, 'Length') ?? 5, A, B); break;
      case 'RodConstraint': data = J.spring(this.p<number>(id, 'Length') ?? 5, 5e4, 500, A, B); break;
      case 'SpringConstraint': data = J.spring(this.p<number>(id, 'FreeLength') ?? 1, this.p<number>(id, 'Stiffness') ?? 0, this.p<number>(id, 'Damping') ?? 0, A, B); break;
      default: data = J.prismatic(A, B, X(fa));
    }
    if (n.cls === 'HingeConstraint' && this.p<boolean>(id, 'LimitsEnabled')) {
      data.limitsEnabled = true;
      data.limits = [((this.p<number>(id, 'LowerAngle') ?? -45) * Math.PI) / 180, ((this.p<number>(id, 'UpperAngle') ?? 45) * Math.PI) / 180];
    }
    if ((n.cls === 'PrismaticConstraint' || n.cls === 'CylindricalConstraint') && this.p<boolean>(id, 'LimitsEnabled')) {
      data.limitsEnabled = true;
      data.limits = [this.p<number>(id, 'LowerLimit') ?? 0, this.p<number>(id, 'UpperLimit') ?? 5];
    }
    const joint = this.world.createImpulseJoint(data, a.body, b.body, true);
    // ActuatorType: 1 motor, 2 servo.
    const actuator = this.p<number>(id, 'ActuatorType') ?? 0;
    const motor = joint as unknown as { configureMotorVelocity?(v: number, f: number): void; configureMotorPosition?(p: number, s: number, d: number): void };
    const hinge = n.cls === 'HingeConstraint';
    if (actuator === 1 && motor.configureMotorVelocity) motor.configureMotorVelocity(this.p<number>(id, hinge ? 'AngularVelocity' : 'Velocity') ?? 0, 1e4);
    if (actuator === 2 && motor.configureMotorPosition) motor.configureMotorPosition(hinge ? ((this.p<number>(id, 'TargetAngle') ?? 0) * Math.PI) / 180 : (this.p<number>(id, 'TargetPosition') ?? 0), 1e4, 1e3);
    this.constraints.set(id, joint);
  }
  private applyForces(dt: number) {
    for (const id of this.forces) {
      const n = this.tree.get(id);
      if (!n) { this.forces.delete(id); continue; }
      if (this.p(id, 'Enabled') === false) continue;
      const at = this.p<string>(id, 'Attachment0');
      const part = n.cls.startsWith('Body') ? n.parent : at && this.tree.get(at)?.parent;
      const a = part ? this.asm.get(part) : null;
      if (!a || a.anchored) continue;
      const b = a.body, m = b.mass();
      const vel = a3(b.linvel()), spin = a3(b.angvel());
      const push = (want: Vec3, max: number | Vec3, k = 1) => {
        const f = M.scale(M.sub(want, vel), (m * k) / dt);
        const lim = typeof max === 'number' ? Math.min(1, max / (M.len(f) || 1)) : null;
        const g: Vec3 = lim !== null ? M.scale(f, lim) : [clamp(f[0], (max as Vec3)[0]), clamp(f[1], (max as Vec3)[1]), clamp(f[2], (max as Vec3)[2])];
        b.applyImpulse(v(M.scale(g, dt)), true);
      };
      const lift = () => b.applyImpulse({ x: 0, y: this.gravity * m * dt, z: 0 }, true);
      const here = a3(b.translation());
      switch (n.cls) {
        case 'LinearVelocity': lift(); push(this.p<Vec3>(id, 'VectorVelocity') ?? [0, 0, 0], this.p<number>(id, 'MaxForce') ?? 0); break;
        case 'BodyVelocity': { const f = this.p<Vec3>(id, 'MaxForce') ?? [4000, 4000, 4000]; if (f[1] > 0) lift(); push(this.p<Vec3>(id, 'Velocity') ?? [0, 2, 0], f); break; }
        case 'AlignPosition': case 'BodyPosition': {
          const to = n.cls === 'BodyPosition' ? this.p<Vec3>(id, 'Position') : this.p<number>(id, 'Mode') === 0 ? this.p<Vec3>(id, 'Position') : this.worldOf(this.p<string>(id, 'Attachment1'));
          if (!to) break;
          const rate = n.cls === 'BodyPosition' ? 10 : (this.p<number>(id, 'Responsiveness') ?? 10);
          const max = n.cls === 'BodyPosition' ? (this.p<Vec3>(id, 'MaxForce') ?? [4000, 4000, 4000]) : (this.p<number>(id, 'MaxForce') ?? 0);
          lift();
          push(M.scale(M.sub(to, here), Math.min(rate, 0.9 / dt)), this.p<boolean>(id, 'RigidityEnabled') ? Infinity : max);
          break;
        }
        case 'VectorForce': case 'BodyForce': case 'BodyThrust': {
          const f = this.p<Vec3>(id, 'Force') ?? [0, 0, 0];
          const local = n.cls === 'BodyThrust' || (n.cls === 'VectorForce' && this.p<number>(id, 'RelativeTo') === 0);
          b.applyImpulse(v(M.scale(local ? M.rotate(this.cf(part!), f) : f, dt)), true);
          break;
        }
        case 'AngularVelocity': b.setAngvel(v(this.p<Vec3>(id, 'AngularVelocity') ?? [0, 0, 0]), true); break;
        case 'BodyAngularVelocity': b.setAngvel(v(this.p<Vec3>(id, 'AngularVelocity') ?? [0, 2, 0]), true); break;
        case 'Torque': b.applyTorqueImpulse(v(M.scale(this.p<Vec3>(id, 'Torque') ?? [0, 0, 0], dt)), true); break;
        case 'AlignOrientation': case 'BodyGyro': {
          const goal = n.cls === 'BodyGyro' || this.p<number>(id, 'Mode') === 0 ? this.p<CF>(id, 'CFrame') : this.worldCF(this.p<string>(id, 'Attachment1'));
          if (!goal) break;
          const q = M.toQuat(M.mul(goal, M.inverse(M.withPos(this.cf(part!), [0, 0, 0]))));
          const s = q.w < 0 ? -1 : 1, ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
          const l = Math.hypot(q.x, q.y, q.z) || 1;
          const k = Math.min(this.p<number>(id, 'Responsiveness') ?? 10, 0.8 / dt) * ang * s;
          const want: Vec3 = [(q.x / l) * k, (q.y / l) * k, (q.z / l) * k];
          b.setAngvel(v([spin[0] + (want[0] - spin[0]) * 0.6, spin[1] + (want[1] - spin[1]) * 0.6, spin[2] + (want[2] - spin[2]) * 0.6]), true);
        }
      }
    }
  }
  private worldCF(at: string | null | undefined): CF | null {
    const n = at ? this.tree.get(at) : null;
    return n?.parent ? M.mul(this.cf(n.parent), this.p<CF>(n.id, 'CFrame') ?? M.identity()) : null;
  }
  private worldOf(at: string | null | undefined): Vec3 | null { const c = this.worldCF(at); return c && M.pos(c); }

  poke(id: string, k: 'vel' | 'avel' | 'imp' | 'aimp', x: Vec3) {
    this.rebuild();
    const ch = this.limbOf.get(id);
    if (ch) {
      if (k === 'vel') { ch.vy = x[1]; ch.impulse = [x[0], 0, x[2]]; ch.grounded = ch.grounded && x[1] <= 0; }
      if (k === 'imp') { ch.vy += x[1] / 14; ch.impulse = M.add(ch.impulse, [x[0] / 14, 0, x[2] / 14]); if (x[1] > 0) ch.grounded = false; }
      return;
    }
    const a = this.asm.get(id);
    if (!a) return;
    if (a.anchored) { if (k === 'vel') this.belts.set(id, x); return; }
    if (k === 'vel') a.body.setLinvel(v(x), true);
    else if (k === 'avel') a.body.setAngvel(v(x), true);
    else if (k === 'imp') a.body.applyImpulse(v(x), true);
    else a.body.applyTorqueImpulse(v(x), true);
  }
  /** Anchored parts with a velocity carry whatever stands on them, like a conveyor. */
  private belts = new Map<string, Vec3>();

  setGroup(a: string, b?: string, collide?: boolean) {
    if (!this.groups.includes(a) && this.groups.length < 16) this.groups.push(a);
    if (b !== undefined) {
      const key = [a, b].sort().join('|');
      if (collide) this.apart.delete(key); else this.apart.add(key);
    }
    for (const [id, x] of this.asm) x.parts.get(id)!.collider.setCollisionGroups(this.groupBits(id));
    for (const c of this.characters.values()) { c.capsule.setCollisionGroups(this.groupBits(c.root)); for (const [id, l] of c.limbs) l.collider.setCollisionGroups(this.groupBits(id)); }
  }
  groupsCollide(a: string, b: string) { return !this.apart.has([a, b].sort().join('|')); }
  hasGroup(a: string) { return this.groups.includes(a); }

  setTerrain(id: string, meshes: { vertices: Float32Array; indices: Uint32Array }[]) {
    this.stale = true;
    for (const c of this.terrain) { this.owner.delete(c.handle); this.world.removeCollider(c, false); }
    this.terrain = meshes.filter((m) => m.indices.length).map((m) => {
      const c = this.world.createCollider(RAPIER.ColliderDesc.trimesh(m.vertices, m.indices).setFriction(0.5).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS));
      this.owner.set(c.handle, id);
      return c;
    });
  }

  // ------------------------------------------------------------ walking
  private unseat(c: Character) { if (c.seat) { this.onSeat?.(c, null); c.seat = null; c.seatCooldown = 1.5; } }
  onSeat: ((c: Character, seat: string | null) => void) | null = null;

  private walk(c: Character, dt: number): StepResult['hum'][number] {
    const speed = this.p<number>(c.humanoid, 'WalkSpeed') ?? 16;
    const here = a3(c.body.translation());
    c.seatCooldown = Math.max(0, c.seatCooldown - dt);
    let dir: Vec3 = [c.move[0], 0, c.move[2]], reached: boolean | undefined;
    if (c.goal) {
      const d: Vec3 = [c.goal[0] - here[0], 0, c.goal[2] - here[2]];
      const l = M.len(d);
      c.goalAge += dt;
      if (l < Math.max(0.5, speed * dt)) { reached = true; c.goal = null; dir = [0, 0, 0]; } else if (c.goalAge > 8) { reached = false; c.goal = null; dir = [0, 0, 0]; } else dir = M.scale(d, 1 / l);
    }
    const l = M.len(dir);
    if (l > 1) dir = M.scale(dir, 1 / l);
    const still = this.p<boolean>(c.root, 'Anchored') || this.p<boolean>(c.humanoid, 'PlatformStand') === true;
    if (c.seat) {
      const s = this.tree.get(c.seat);
      if (!s || c.jump) this.unseat(c);
      else {
        const sc = this.cf(c.seat);
        const sit = M.mul(sc, M.at([0, this.size(c.seat)[1] / 2 + this.size(c.root)[1] / 2 + 0.5, 0]));
        c.facing = Math.atan2(sit[5], sit[11]);
        c.body.setNextKinematicTranslation(v(M.pos(sit)));
        c.jump = false; c.vy = 0; c.speed = 0;
        return { id: c.humanoid, d: dir, g: true, s: 0, ...(reached === undefined ? {} : { reached }) };
      }
    }
    if (still) { c.speed = 0; c.jump = false; return { id: c.humanoid, d: [0, 0, 0], g: c.grounded, s: 0 }; }
    // Trusses are climbed by walking into them.
    c.climbing = false;
    if (l > 0.1) {
      const hit = this.ray([here[0], here[1] - c.feet * 0.6, here[2]], M.scale(dir, 2.2), { solid: true, ids: [c.model], exclude: true });
      if (hit && this.tree.get(hit.id)?.cls === 'TrussPart') { c.climbing = true; c.vy = speed * 0.7; }
    }
    if (c.jump && (c.grounded || c.climbing)) {
      const usePower = this.p<boolean>(c.humanoid, 'UseJumpPower') ?? true;
      c.vy = usePower ? (this.p<number>(c.humanoid, 'JumpPower') ?? 50) : Math.sqrt(2 * this.gravity * (this.p<number>(c.humanoid, 'JumpHeight') ?? 7.2));
      c.grounded = false; c.jumping = true;
    }
    c.jump = false;
    if (!c.climbing) c.vy = c.grounded && c.vy <= 0 ? -2 : Math.max(c.vy - this.gravity * dt, -400);
    // What it stands on carries it.
    let carry: Vec3 = [0, 0, 0];
    if (c.grounded) {
      const under = this.ray(here, [0, -(c.feet + 0.8), 0], { solid: true, ids: [c.model], exclude: true });
      if (under) {
        const belt = this.belts.get(under.id), a = this.asm.get(under.id);
        if (belt) carry = belt; else if (a && !a.anchored) { const lv = a3(a.body.linvel()); carry = [lv[0], 0, lv[2]]; }
      }
    }
    c.impulse = M.scale(c.impulse, Math.exp(-(c.grounded ? 8 : 0.8) * dt));
    const want: Vec3 = [(dir[0] * speed + carry[0] + c.impulse[0]) * dt, c.vy * dt, (dir[2] * speed + carry[2] + c.impulse[2]) * dt];
    this.walker.setMaxSlopeClimbAngle(((this.p<number>(c.humanoid, 'MaxSlopeAngle') ?? 89) * Math.PI) / 180);
    this.walker.setMinSlopeSlideAngle(((this.p<number>(c.humanoid, 'MaxSlopeAngle') ?? 89) * Math.PI) / 180);
    if (c.vy > 0) this.walker.disableSnapToGround(); else this.walker.enableSnapToGround(0.6);
    this.walker.computeColliderMovement(c.capsule, v(want), RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, this.groupBits(c.root), (o) => o.handle !== c.capsule.handle);
    const got = this.walker.computedMovement();
    const was = c.grounded;
    c.grounded = this.walker.computedGrounded() && c.vy <= 0;
    if (c.vy > 0 && got.y < want[1] * 0.2 && !was) c.vy = 0; // bumped a ceiling
    if (c.grounded) { c.vy = 0; c.jumping = false; }
    c.body.setNextKinematicTranslation({ x: here[0] + got.x, y: here[1] + got.y, z: here[2] + got.z });
    if (l > 0.05 && this.p<boolean>(c.humanoid, 'AutoRotate') !== false) {
      const to = Math.atan2(-dir[0], -dir[2]);
      let d = to - c.facing;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      c.facing += d * Math.min(1, dt * 14);
    }
    c.speed = Math.round(Math.hypot(got.x - carry[0] * dt, got.z - carry[2] * dt) / dt * 10) / 10;
    return { id: c.humanoid, d: dir, g: c.grounded, s: c.speed, ...(reached === undefined ? {} : { reached }), ...(here[1] < this.fallHeight ? { fell: true } : {}) };
  }
  /** Writes a character's part positions into the tree from its body. */
  private place(c: Character) {
    const t = c.body.translation();
    const root = M.yaw([t.x, t.y, t.z], c.facing);
    for (const [id, l] of c.limbs) {
      const n = this.tree.nodes.get(id);
      if (n) n.props.CFrame = { t: 'CFrame', v: M.mul(root, l.local) };
    }
    return root;
  }

  // ------------------------------------------------------------ one step
  step(dt: number): StepResult {
    this.time += dt;
    this.rebuild();
    this.world.timestep = dt;
    this.applyForces(dt);
    const hum: StepResult['hum'] = [];
    for (const c of this.characters.values()) {
      hum.push(this.walk(c, dt));
      c.body.setNextKinematicRotation(M.toQuat(M.yaw([0, 0, 0], c.facing)));
    }
    if (this.passes.size) this.world.step(this.events, this.hooks); else this.world.step(this.events);
    this.stale = false;
    const move: StepResult['move'] = [];
    const send = (id: string, cf: CF, vel: Vec3) => {
      const r = [...cf.map((x) => Math.round(x * 1e4) / 1e4), ...vel.map((x) => Math.round(x * 100) / 100)];
      const key = r.join();
      if (this.lastSent.get(id) === key) return;
      this.lastSent.set(id, key);
      this.tree.touched.add(id);
      move.push([id, ...r]);
    };
    const done = new Set<Assembly>();
    this.world.forEachActiveRigidBody((b) => { if (b.isDynamic()) this.awake.add(b.handle); });
    for (const a of this.asm.values()) {
      if (done.has(a) || a.anchored || !this.awake.has(a.body.handle)) continue;
      done.add(a);
      const base = M.fromQuat(a.body.translation(), a.body.rotation());
      const vel = a3(a.body.linvel());
      for (const [id, p] of a.parts) {
        const cf = M.mul(base, p.local);
        const n = this.tree.nodes.get(id);
        if (n) { n.props.CFrame = { t: 'CFrame', v: cf }; send(id, cf, vel); }
      }
      if (base[1] < this.fallHeight) this.fallen.push(a.root);
    }
    this.awake.clear();
    for (const c of this.characters.values()) {
      const root = this.place(c);
      const vel: Vec3 = [c.move[0] * c.speed, c.vy, c.move[2] * c.speed];
      for (const [id, l] of c.limbs) send(id, M.mul(root, l.local), vel);
    }
    return { move, touch: this.touches(), hum };
  }
  private awake = new Set<number>();
  /** Parts that fell below Workspace.FallenPartsDestroyHeight since the last read. */
  fallen: string[] = [];

  private touches(): StepResult['touch'] {
    const out: StepResult['touch'] = [];
    this.events.drainCollisionEvents((h1, h2, began) => {
      const a = this.owner.get(h1), b = this.owner.get(h2);
      if (!a || !b || a === b) return;
      const ca = this.limbOf.get(a), cb = this.limbOf.get(b);
      if (ca && ca === cb) return;
      const key = a < b ? a + ' ' + b : b + ' ' + a;
      const n = (this.touching.get(key) ?? 0) + (began ? 1 : -1);
      if (n > 0) this.touching.set(key, n); else this.touching.delete(key);
      if (began ? n === 1 : n <= 0) out.push([began, a, b]);
      if (began) for (const [c, seat] of [[ca, b], [cb, a]] as const) {
        if (c && !c.seat && !c.seatCooldown && !c.dead) {
          const s = this.tree.get(seat);
          if ((s?.cls === 'Seat' || s?.cls === 'VehicleSeat') && !this.p(seat, 'Disabled') && !this.p(seat, 'Occupant')) { c.seat = seat; this.onSeat?.(c, seat); }
        }
      }
    });
    return out;
  }

  // ------------------------------------------------------------ questions scripts ask
  private accept(f: QueryFilter) {
    const roots = f.ids ?? [];
    return (c: Collider) => {
      const id = this.owner.get(c.handle);
      if (!id) return false;
      if (f.solid ? c.isSensor() && !this.limbOf.has(id) : this.tree.get(id)?.cls !== 'Terrain' && this.p<boolean>(id, 'CanQuery') === false) return false;
      if (!roots.length) return f.exclude !== false;
      const under = roots.some((r) => this.tree.within(id, r));
      return f.exclude ? !under : under;
    };
  }
  ray(o: Vec3, d: Vec3, f: QueryFilter): RayHit | null {
    const l = M.len(d);
    if (l < 1e-9) return null;
    const h = this.world.castRayAndGetNormal(new RAPIER.Ray(v(o), v(M.scale(d, 1 / l))), l, false, undefined, undefined, undefined, undefined, this.accept(f));
    const id = h && this.owner.get(h.collider.handle);
    if (!h || !id) return null;
    const t = h.timeOfImpact;
    return { id, p: M.add(o, M.scale(d, t / l)), n: a3(h.normal), t };
  }
  private inShape(c: CF, shape: InstanceType<typeof RAPIER.Shape>, f: QueryFilter) {
    const out = new Set<string>();
    this.world.intersectionsWithShape(v(M.pos(c)), M.toQuat(c), shape, (col) => { const id = this.owner.get(col.handle); if (id) out.add(id); return true; }, undefined, undefined, undefined, undefined, this.accept(f));
    return [...out];
  }
  box(c: CF, s: Vec3, f: QueryFilter) { return this.inShape(c, new RAPIER.Cuboid(s[0] / 2, s[1] / 2, s[2] / 2), f); }
  ball(p: Vec3, r: number, f: QueryFilter) { return this.inShape(M.at(p), new RAPIER.Ball(r), f); }
  overlap(id: string, f: QueryFilter) { return this.box(this.cf(id), this.size(id), f).filter((x) => x !== id); }
}
const clamp = (x: number, m: number) => Math.max(-m, Math.min(m, x));
