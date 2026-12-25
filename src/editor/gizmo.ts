import * as THREE from 'three';
import type { CFrameArray as CF, Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';

export type GizmoMode = 'move' | 'rotate' | 'scale';
export interface Handle { mode: GizmoMode; axis: 0 | 1 | 2; dir: 1 | -1 }
export const AXIS_COLORS = [0xff5a4f, 0x57c84d, 0x4a8dff];
const UNIT: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** Move arrows, rotate rings and scale knobs, sized in screen space with finger-sized targets. */
export class Gizmo {
  readonly group = new THREE.Group();
  private kids = new Map<string, THREE.Object3D>();
  private mats = AXIS_COLORS.map((c) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.95, toneMapped: false }));
  private hot = new THREE.MeshBasicMaterial({ color: 0xffd23f, depthTest: false, transparent: true, toneMapped: false });
  frame: CF = M.identity();
  half: Vec3 = [2, 2, 2];
  mode: GizmoMode | null = null;
  private unit = 1;

  constructor() {
    for (const axis of [0, 1, 2] as const) {
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...UNIT[axis]!));
      for (const dir of [1, -1] as const) {
        const arrow = new THREE.Group();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 20), this.mats[axis]), shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 8), this.mats[axis]);
        cone.position.y = 0.42; shaft.position.y = 0;
        arrow.add(cone, shaft);
        arrow.quaternion.copy(turn);
        if (dir < 0) arrow.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI));
        this.add(`move${axis}${dir}`, arrow);
        this.add(`scale${axis}${dir}`, new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), this.mats[axis]));
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.022, 10, 72), this.mats[axis]);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...UNIT[axis]!));
      this.add(`rotate${axis}1`, ring);
    }
  }
  private add(key: string, o: THREE.Object3D) { o.traverse((x) => { x.renderOrder = 100; }); o.visible = false; this.kids.set(key, o); this.group.add(o); }

  /** Puts the handles around a box, at a constant size on screen. */
  update(mode: GizmoMode | null, frame: CF, half: Vec3, studsPerPixel: number) {
    this.mode = mode; this.frame = frame; this.half = half;
    this.unit = studsPerPixel * 62;
    const q = M.toQuat(frame);
    for (const [k, o] of this.kids) {
      o.visible = !!mode && k.startsWith(mode);
      if (!o.visible) continue;
      const axis = Number(k[mode!.length]), dir = k.endsWith('-1') ? -1 : 1;
      if (mode === 'rotate') { o.position.set(frame[0], frame[1], frame[2]); const r = this.radius(); o.scale.setScalar(r); (o as THREE.Mesh).quaternion.copy(new THREE.Quaternion(q.x, q.y, q.z, q.w)).multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...UNIT[axis]!))); continue; }
      const p = this.spot({ mode: mode!, axis: axis as 0, dir });
      o.position.set(...p);
      o.scale.setScalar(this.unit);
      if (mode === 'move') { const w = M.rotate(frame, M.scale(UNIT[axis]!, dir)); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...w)); }
    }
  }
  private radius() { return Math.max(M.len(this.half) * 1.05, this.unit * 1.1); }
  axis(h: Handle): Vec3 { return M.scale(M.rotate(this.frame, UNIT[h.axis]!), h.mode === 'rotate' ? 1 : h.dir); }
  spot(h: Handle): Vec3 {
    const d = this.half[h.axis]! + this.unit * (h.mode === 'move' ? 0.55 : 0.32);
    return M.add(M.pos(this.frame), M.scale(M.rotate(this.frame, UNIT[h.axis]!), d * h.dir));
  }
  highlight(h: Handle | null) {
    for (const [k, o] of this.kids) { const on = !!h && k === `${h.mode}${h.axis}${h.mode === 'rotate' ? 1 : h.dir}`, axis = Number(k.replace(/\D*/, '')[0]); o.traverse((x) => { if (x instanceof THREE.Mesh) x.material = on ? this.hot : this.mats[axis]!; }); }
  }

  /** The handle nearest a screen point, within reach of a finger or a mouse. */
  hit(x: number, y: number, project: (p: Vec3) => [number, number, boolean], reach: number): Handle | null {
    if (!this.mode) return null;
    let best: Handle | null = null, d = reach;
    for (const axis of [0, 1, 2] as const) {
      if (this.mode === 'rotate') {
        const a = M.rotate(this.frame, UNIT[(axis + 1) % 3]!), b = M.rotate(this.frame, UNIT[(axis + 2) % 3]!), r = this.radius();
        for (let i = 0; i < 72; i++) {
          const t = (i / 72) * Math.PI * 2, [px, py, ok] = project(M.add(M.pos(this.frame), M.add(M.scale(a, Math.cos(t) * r), M.scale(b, Math.sin(t) * r))));
          const k = Math.hypot(px - x, py - y) + 2;
          if (ok && k < d) { d = k; best = { mode: 'rotate', axis, dir: 1 }; }
        }
        continue;
      }
      for (const dir of [1, -1] as const) {
        const h: Handle = { mode: this.mode, axis, dir }, [px, py, ok] = project(this.mode === 'move' ? M.add(this.spot(h), M.scale(this.axis(h), this.unit * 0.3)) : this.spot(h));
        const k = Math.hypot(px - x, py - y);
        if (ok && k < d) { d = k; best = h; }
      }
    }
    return best;
  }
}
/** How far along a line the closest point to a ray is. */
export function alongAxis(p: Vec3, axis: Vec3, o: Vec3, d: Vec3): number {
  const w = M.sub(p, o), b = axis[0] * d[0] + axis[1] * d[1] + axis[2] * d[2], dw = d[0] * w[0] + d[1] * w[1] + d[2] * w[2], aw = axis[0] * w[0] + axis[1] * w[1] + axis[2] * w[2], q = 1 - b * b;
  return q < 1e-6 ? 0 : (b * dw - aw) / q;
}
/** Angle of a ray's crossing point around an axis. */
export function angleOn(frame: CF, axis: 0 | 1 | 2, o: Vec3, d: Vec3): number | null {
  const inv = M.inverse(frame), lo = M.apply(inv, o), ld = M.rotate(inv, d);
  if (Math.abs(ld[axis]!) < 0.05) return null;
  const t = -lo[axis]! / ld[axis]!, p = M.add(lo, M.scale(ld, t));
  return Math.atan2(p[(axis + 2) % 3]!, p[(axis + 1) % 3]!);
}
