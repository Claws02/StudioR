import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { SceneView } from '@/scene/render/view';
import { boundsOf, centre, type Hit, partsUnder, pick } from '@/scene/pick';
import { isA } from '@/scene/reflection';
import { VOXEL_PROP, Voxels } from '@/scene/terrain/voxels';
import { type CFrameArray as CF, pv, type Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import { alongAxis, angleOn, Gizmo, type GizmoMode, type Handle } from './gizmo';
import type { AnimateStage } from './animate';
import type { Editor } from './editor';

type Mode = 'none' | 'wait' | 'orbit' | 'pinch' | 'pan' | 'look' | 'gizmo' | 'drag' | 'marquee' | 'sculpt' | 'limb';
interface Start { parts: { id: string; cf: CF; size: Vec3 }[]; models: string[]; lo: Vec3; hi: Vec3; frame: CF; depth: number; value: number }

/** The editing camera, touch and mouse input, handles and outlines on top of the shared scene view. */
export class Viewport {
  readonly view: SceneView;
  readonly persp = new THREE.PerspectiveCamera(60, 1, 0.1, 6000);
  readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, -3000, 6000);
  target = new THREE.Vector3(0, 2, 0);
  yaw = 0.7; pitch = 0.5; dist = 45;
  private gizmo = new Gizmo();
  private outline: LineSegments2;
  private grid: THREE.Mesh;
  private brush: THREE.Mesh;
  private pointers = new Map<number, { x: number; y: number; type: string }>();
  private mode: Mode = 'none';
  private down = { x: 0, y: 0, t: 0, button: 0, type: 'mouse', shift: false, hit: null as Hit | null };
  private handle: Handle | null = null;
  private start: Start | null = null;
  private pinch = { d: 0, x: 0, y: 0 };
  private lastTap = { t: 0, x: 0, y: 0 };
  private dirty = true;
  private raf = 0;
  private last = performance.now();
  private keys = new Set<string>();
  private off: (() => void)[] = [];
  private press = 0;
  voxels = new Voxels();
  /** Fired by a long press or a right click that did not move. */
  onMenu: ((x: number, y: number, id: string | null) => void) | null = null;
  onMarquee: ((r: { x: number; y: number; w: number; h: number } | null) => void) | null = null;
  paused = false;
  fps = 0;

  constructor(readonly canvas: HTMLCanvasElement, private ed: Editor) {
    this.view = new SceneView(canvas);
    const lines = new LineMaterial({ color: 0x3fc1ff, linewidth: 2.5, depthTest: true, transparent: true, toneMapped: false });
    this.outline = new LineSegments2(new LineSegmentsGeometry(), lines);
    this.outline.frustumCulled = false; this.outline.renderOrder = 50; this.outline.visible = false;
    this.grid = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uStep: { value: 4 } },
      vertexShader: 'varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vP; uniform float uStep; float line(float s){ vec2 g = abs(fract(vP.xz / s - 0.5) - 0.5) / fwidth(vP.xz / s); return 1.0 - min(min(g.x, g.y), 1.0); }
void main(){ float f = clamp(1.0 - length(vP.xz - cameraPosition.xz) / (uStep * 60.0), 0.0, 1.0); float a = max(line(uStep) * 0.16, line(uStep * 5.0) * 0.34) * f; gl_FragColor = vec4(vec3(0.05, 0.08, 0.12), a); }`,
    }));
    this.grid.renderOrder = 2;
    this.brush = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x3fc1ff, transparent: true, opacity: 0.18, depthWrite: false }));
    this.brush.visible = false; this.brush.renderOrder = 40;
    this.view.scene.add(this.outline, this.gizmo.group, this.grid, this.brush);
    this.rebind();
    this.off.push(ed.onDoc((c) => {
      if (c.reset) this.rebind();
      else { this.view.sync(c); this.anim?.refresh(); const t = this.terrainId(); if (t && c.touched.has(t)) { const v = ed.doc.get(t)?.props[VOXEL_PROP]?.v; if (v !== this.savedVoxels) { this.savedVoxels = v; this.voxels = Voxels.fromProps(ed.doc.get(t)!.props); } } }
      this.dirty = true;
    }), ed.subscribe(() => { this.dirty = true; }));
    ed.lookPoint = () => this.lookPoint();
    ed.focusView = (ids, distance) => this.focus(ids, distance);
    this.listen();
    this.loop();
  }
  private savedVoxels: unknown;
  private terrainId() { const ws = this.ed.doc.service('Workspace'); return ws && this.ed.doc.children(ws.id).find((c) => c.cls === 'Terrain')?.id; }
  /** While set, the view shows this rig's pose and drags turn its joints. */
  private anim: AnimateStage | null = null;
  animate(a: AnimateStage | null) {
    if (this.anim === a) return;
    if (this.anim) this.anim.onPose = () => {};
    this.anim = a;
    if (a) a.onPose = (touched) => { this.view.sync({ touched, removed: new Set(), structural: false, reset: false }); this.dirty = true; };
    this.alone();
    this.rebind();
    a?.refresh();
  }
  /** Only the rig shows while it is being posed, so nothing stands in the way of a finger. */
  private alone() {
    const { doc } = this.ed, a = this.anim, h = this.view.parts.hidden;
    h.clear();
    if (a?.model) for (const n of doc.walk(doc.service('Workspace')!.id)) if (isA(n.cls, 'BasePart') && !doc.isAncestor(a.model, n.id)) h.add(n.id);
    this.aloneFor = a?.model ?? null;
  }
  private aloneFor: string | null = null;
  private get tree() { return this.anim?.tree ?? this.ed.doc; }
  private limb: { part: string; x: number; y: number; turn: CF; depth: number; slide: boolean } | null = null;
  /** A drag swings the limb around its joint, facing the screen, the way you would push a doll's arm. The hips slide instead. */
  private moveLimb(x: number, y: number) {
    const l = this.limb, a = this.anim;
    if (!l || !a) return;
    const pivot = a.pivot(l.part), [px, py] = this.project(pivot), now = this.tree.prop(l.part, 'CFrame')!.v as CF, e = this.camera.matrixWorld.elements;
    let world: CF;
    if (l.slide) { const k = this.studsPerPixel(pivot), dx = (x - l.x) * k, dy = (y - l.y) * k; world = M.mul(M.at([e[0]! * dx - e[4]! * dy, e[1]! * dx - e[5]! * dy, e[2]! * dx - e[6]! * dy]), now); }
    else {
      if (Math.hypot(x - px, y - py) < 8 || Math.hypot(l.x - px, l.y - py) < 8) { l.x = x; l.y = y; return; }
      const by = Math.atan2(l.y - py, l.x - px) - Math.atan2(y - py, x - px);
      world = M.mul(M.mul(M.mul(M.at(pivot), M.axisAngle([e[8]!, e[9]!, e[10]!], by)), M.at(M.scale(pivot, -1))), now);
    }
    l.x = x; l.y = y;
    a.key(l.part, a.turnFor(l.part, world), l.depth);
  }
  private rebind() {
    this.view.bind(this.tree, this.ed.doc.all());
    const t = this.terrainId();
    this.voxels = Voxels.fromProps(t ? this.ed.doc.need(t).props : {});
    this.savedVoxels = t && this.ed.doc.need(t).props[VOXEL_PROP]?.v;
    this.dirty = true;
  }
  invalidate() { this.dirty = true; }

  // ------------------------------------------------------------ camera
  get camera() { return this.ed.ortho ? this.flat : this.persp; }
  private aim() {
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch));
    this.dist = Math.max(0.6, Math.min(2500, this.dist));
    const c = Math.cos(this.pitch), back = new THREE.Vector3(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c);
    for (const cam of [this.persp, this.flat]) {
      cam.position.copy(this.target).addScaledVector(back, cam === this.persp ? this.dist : Math.max(this.dist, 200));
      cam.up.set(0, 1, 0);
      if (Math.abs(this.pitch) > 1.54) cam.up.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(Math.sign(this.pitch));
      cam.lookAt(this.target);
    }
    const a = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight), h = this.dist * Math.tan((this.persp.fov * Math.PI) / 360);
    this.persp.aspect = a;
    this.flat.left = -h * a; this.flat.right = h * a; this.flat.top = h; this.flat.bottom = -h;
    this.persp.updateProjectionMatrix(); this.flat.updateProjectionMatrix();
    this.persp.updateMatrixWorld(); this.flat.updateMatrixWorld();
  }
  studsPerPixel(p: Vec3) {
    const h = Math.max(1, this.canvas.clientHeight);
    return this.ed.ortho ? (this.flat.top * 2) / h : (2 * this.persp.position.distanceTo(new THREE.Vector3(...p)) * Math.tan((this.persp.fov * Math.PI) / 360)) / h;
  }
  ray(x: number, y: number): { o: Vec3; d: Vec3 } {
    const n = new THREE.Vector2((x / this.canvas.clientWidth) * 2 - 1, 1 - (y / this.canvas.clientHeight) * 2), r = new THREE.Raycaster();
    this.aim();
    r.setFromCamera(n, this.camera);
    return { o: r.ray.origin.toArray() as Vec3, d: r.ray.direction.toArray() as Vec3 };
  }
  project = (p: Vec3): [number, number, boolean] => {
    const v = new THREE.Vector3(...p).project(this.camera);
    return [((v.x + 1) / 2) * this.canvas.clientWidth, ((1 - v.y) / 2) * this.canvas.clientHeight, v.z < 1];
  };
  pan(dx: number, dy: number) {
    const k = this.studsPerPixel(this.target.toArray() as Vec3), e = this.camera.matrixWorld.elements;
    this.target.x -= (e[0]! * dx - e[4]! * dy) * k; this.target.y -= (e[1]! * dx - e[5]! * dy) * k; this.target.z -= (e[2]! * dx - e[6]! * dy) * k;
    this.dirty = true;
  }
  orbit(dx: number, dy: number) { this.yaw -= dx * 0.0062; this.pitch += dy * 0.0062; this.dirty = true; }
  private look(dx: number, dy: number) {
    const eye = this.persp.position.clone();
    this.yaw -= dx * 0.004; this.pitch += dy * 0.004;
    this.aim();
    this.target.add(eye.sub(this.persp.position));
    this.dirty = true;
  }
  zoom(f: number, x?: number, y?: number) {
    const before = x !== undefined ? this.ray(x, y!) : null, old = this.dist;
    this.dist = Math.max(0.6, Math.min(2500, this.dist * f));
    if (before) { const k = 1 - this.dist / old, p = M.add(before.o, M.scale(before.d, this.ed.ortho ? 200 : old)); this.target.lerp(new THREE.Vector3(...p), k * 0.6); }
    this.dirty = true;
  }
  setView(name: 'top' | 'front' | 'right' | 'home') {
    if (name === 'home') { this.yaw = 0.7; this.pitch = 0.5; } else [this.yaw, this.pitch] = name === 'top' ? [0, 1.55] : name === 'front' ? [Math.PI, 0] : [Math.PI / 2, 0];
    this.dirty = true;
  }
  focus(ids: string[], distance = 10) {
    const all = partsUnder(this.ed.doc, ids), free = all.filter((id) => !this.locked(id)), b = boundsOf(this.ed.doc, free.length ? free : all);
    if (!b) return;
    this.target.set(...centre(b));
    this.dist = Math.max(distance, M.len(M.sub(b.hi, b.lo)) * 1.15);
    this.dirty = true;
  }
  /** The spot in the middle of the screen where a new part should land. */
  lookPoint(): Vec3 {
    const { o, d } = this.ray(this.canvas.clientWidth / 2, this.canvas.clientHeight / 2), h = this.surface(o, d);
    if (h && h.t < 400) return h.point;
    return [this.target.x, Math.max(0, this.target.y), this.target.z];
  }
  /** Parts, then terrain, then the ground plane. */
  private surface(o: Vec3, d: Vec3, skip: ReadonlySet<string> = new Set()): Hit | null {
    const h = pick(this.ed.doc, o, d, (id) => !skip.has(id)), t = this.terrainHit(o, d);
    if (h && (!t || h.t < t.t)) return h;
    if (t) return t;
    if (d[1] < -1e-4 && o[1] > 0) { const k = -o[1] / d[1]; return { id: '', t: k, point: M.add(o, M.scale(d, k)), normal: [0, 1, 0] }; }
    return null;
  }
  terrainHit(o: Vec3, d: Vec3): Hit | null {
    if (this.voxels.empty) return null;
    const step = 1.2;
    for (let t = 0; t < 900; t += step) {
      const p = M.add(o, M.scale(d, t)), [m, occ] = this.voxels.get(Math.floor(p[0] / 4), Math.floor(p[1] / 4), Math.floor(p[2] / 4));
      if (m > 1 && occ > 110) return { id: this.terrainId() ?? '', t, point: p, normal: [0, 1, 0] };
    }
    return null;
  }

  // ------------------------------------------------------------ input
  private listen() {
    const c = this.canvas;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)); };
    on(c, 'pointerdown', (e) => this.onDown(e));
    on(c, 'pointermove', (e) => this.onMove(e));
    on(c, 'pointerup', (e) => this.onUp(e));
    on(c, 'pointercancel', (e) => this.onUp(e, true));
    on(c, 'contextmenu', (e) => e.preventDefault());
    on(c, 'wheel', (e) => { e.preventDefault(); const r = c.getBoundingClientRect(); if (e.shiftKey) this.pan(-e.deltaX - e.deltaY, 0); else this.zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.012 : 0.0016)), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    // Safari's own page zoom must not fight the viewport.
    for (const g of ['gesturestart', 'gesturechange']) { const f = (e: Event) => e.preventDefault(); c.addEventListener(g, f); this.off.push(() => c.removeEventListener(g, f)); }
    const key = (e: KeyboardEvent, down: boolean) => {
      const t = e.target as HTMLElement;
      if (this.paused || t.closest('input,textarea,select,[contenteditable="true"],.cm-editor') || e.metaKey || e.ctrlKey || e.altKey) { this.keys.clear(); return; }
      const k = e.key.toLowerCase();
      if ('wasdqe'.includes(k) && k.length === 1) { if (down) this.keys.add(k); else this.keys.delete(k); this.dirty = true; }
    };
    const kd = (e: KeyboardEvent) => key(e, true), ku = (e: KeyboardEvent) => key(e, false), blur = () => this.keys.clear();
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur);
    this.off.push(() => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); });
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(c);
    this.off.push(() => ro.disconnect());
    this.resize();
  }
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h) { this.view.resize(w, h, Math.min(devicePixelRatio || 1, 2)); (this.outline.material as LineMaterial).resolution.set(w, h); this.dirty = true; }
  }
  private at(e: PointerEvent | MouseEvent): [number, number] { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  private onDown(e: PointerEvent) {
    if (this.paused) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    const [x, y] = this.at(e);
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic events have no pointer to capture */ }
    this.pointers.set(e.pointerId, { x, y, type: e.pointerType });
    clearTimeout(this.press);
    if (this.pointers.size === 2) { this.cancelDrag(); this.mode = 'pinch'; this.setPinch(); return; }
    if (this.pointers.size > 2) return;
    this.down = { x, y, t: performance.now(), button: e.button, type: e.pointerType, shift: e.shiftKey || e.metaKey || e.ctrlKey, hit: null };
    if (e.button === 1) { this.mode = 'pan'; return; }
    if (e.button === 2) { this.mode = 'look'; return; }
    const { o, d } = this.ray(x, y), touch = e.pointerType === 'touch';
    if (this.anim) {
      const hit = pick(this.tree, o, d, (id) => !this.view.parts.hidden.has(id)), a = this.anim;
      this.down.hit = hit;
      const inRig = hit && a.model && this.ed.doc.isAncestor(a.model, hit.id), part = inRig ? a.limb(hit.id) : null, j = part && a.joint(part);
      if (part && j && a.clip) { this.mode = 'limb'; this.limb = { part, x, y, turn: M.identity(), depth: this.ed.doc.undoDepth, slide: j.a === a.root }; if (this.ed.selection[0] !== part) this.ed.select([part]); }
      else this.mode = 'wait';
      return;
    }
    if (this.ed.tool === 'terrain') { this.mode = 'sculpt'; this.start = { parts: [], models: [], lo: [0, 0, 0], hi: [0, 0, 0], frame: M.identity(), depth: 0, value: NaN }; if (!this.sculptAt(x, y)) this.mode = 'orbit'; return; }
    const h = this.gizmo.hit(x, y, this.project, touch ? 30 : 16);
    if (h) { this.beginGizmo(h, o, d); return; }
    this.down.hit = pick(this.ed.doc, o, d, (id) => !this.locked(id));
    this.mode = 'wait';
    this.press = window.setTimeout(() => { if (this.mode === 'wait') { this.mode = 'none'; this.onMenu?.(x, y, this.down.hit?.id ?? null); } }, 520);
  }
  private locked(id: string) { return this.ed.doc.prop(id, 'Locked')?.v === true; }

  private onMove(e: PointerEvent) {
    const [x, y] = this.at(e), p = this.pointers.get(e.pointerId);
    if (!p) { if (!this.paused && e.pointerType !== 'touch') this.hover(x, y); return; }
    const dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    if (this.mode === 'pinch') { this.movePinch(); return; }
    if (this.mode === 'limb') { if (Math.hypot(x - this.down.x, y - this.down.y) > 5) this.moveLimb(x, y); return; }
    if (this.mode === 'wait' && this.anim) { if (Math.hypot(x - this.down.x, y - this.down.y) > 5) this.mode = 'orbit'; return; }
    if (this.mode === 'wait') {
      if (Math.hypot(x - this.down.x, y - this.down.y) < (this.down.type === 'mouse' ? 4 : 9)) return;
      clearTimeout(this.press);
      const hit = this.down.hit, sel = hit && this.ed.selectedParts.includes(hit.id), touch = this.down.type === 'touch';
      if (hit && (sel || !touch) && this.ed.tool !== 'rotate' && this.ed.tool !== 'scale') { if (!sel) this.ed.select([this.ed.outermost(hit.id)], this.down.shift); this.beginDrag(); this.mode = 'drag'; }
      else this.mode = touch ? 'orbit' : 'marquee';
    }
    if (this.mode === 'orbit') this.orbit(dx, dy);
    else if (this.mode === 'pan') this.pan(dx, dy);
    else if (this.mode === 'look') this.look(dx, dy);
    else if (this.mode === 'gizmo') this.moveGizmo(x, y);
    else if (this.mode === 'drag') this.moveDrag(x, y);
    else if (this.mode === 'sculpt') this.sculptAt(x, y);
    else if (this.mode === 'marquee') this.onMarquee?.({ x: Math.min(x, this.down.x), y: Math.min(y, this.down.y), w: Math.abs(x - this.down.x), h: Math.abs(y - this.down.y) });
  }

  private onUp(e: PointerEvent, cancelled = false) {
    if (!this.pointers.has(e.pointerId)) return;
    const [x, y] = this.at(e);
    this.pointers.delete(e.pointerId);
    clearTimeout(this.press);
    const mode = this.mode, moved = Math.hypot(x - this.down.x, y - this.down.y);
    if (mode === 'pinch') { if (this.pointers.size === 0) this.mode = 'none'; else this.mode = 'orbit'; return; }
    this.mode = 'none';
    this.gizmo.highlight(null);
    if (this.anim && mode === 'wait') { const id = this.down.hit?.id; if (id) { this.anim.pick(id); this.ed.bump(); } }
    else if (mode === 'wait' && !cancelled) this.tap(x, y);
    else if (mode === 'marquee') { this.onMarquee?.(null); if (!cancelled) this.selectBox(Math.min(x, this.down.x), Math.min(y, this.down.y), Math.max(x, this.down.x), Math.max(y, this.down.y)); }
    else if (mode === 'look' && moved < 4) this.onMenu?.(x, y, pick(this.ed.doc, this.ray(x, y).o, this.ray(x, y).d)?.id ?? null);
    else if (mode === 'sculpt') this.endSculpt();
    this.start = null;
    this.dirty = true;
  }
  private tap(x: number, y: number) {
    const now = performance.now(), again = now - this.lastTap.t < 350 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 24;
    this.lastTap = { t: now, x, y };
    const hit = this.down.hit;
    if (!hit) { if (!this.down.shift) this.ed.select([]); return; }
    this.ed.select([again ? hit.id : this.ed.outermost(hit.id)], this.down.shift || this.addMode);
  }
  /** While on, each tap adds to the selection: the touch stand-in for holding Shift. */
  addMode = false;
  private selectBox(x0: number, y0: number, x1: number, y1: number) {
    const got = new Set<string>();
    for (const n of this.ed.doc.walk(this.ed.doc.service('Workspace')!.id)) {
      if (!isA(n.cls, 'BasePart') || n.cls === 'Terrain' || this.locked(n.id)) continue;
      const c = this.ed.doc.prop(n.id, 'CFrame')?.v as CF | undefined;
      if (!c) continue;
      const [x, y, ok] = this.project(M.pos(c));
      if (ok && x >= x0 && x <= x1 && y >= y0 && y <= y1) got.add(this.ed.outermost(n.id));
    }
    this.ed.select([...got], this.down.shift);
  }
  private hover(x: number, y: number) {
    if (this.anim) return;
    if (this.ed.tool === 'terrain') { const { o, d } = this.ray(x, y), h = this.surface(o, d); this.showBrush(h?.point ?? null); return; }
    this.gizmo.highlight(this.gizmo.hit(x, y, this.project, 16));
    this.dirty = true;
  }
  private setPinch() { const [a, b] = [...this.pointers.values()]; if (a && b) this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  private movePinch() {
    const was = this.pinch;
    this.setPinch();
    this.pan(this.pinch.x - was.x, this.pinch.y - was.y);
    if (was.d > 0 && this.pinch.d > 0) this.zoom(was.d / this.pinch.d, this.pinch.x, this.pinch.y);
  }

  // ------------------------------------------------------------ handles
  private frameOf(parts: string[]): { frame: CF; half: Vec3 } | null {
    if (!parts.length) return null;
    const doc = this.ed.doc;
    if (parts.length === 1) { const c = doc.prop(parts[0]!, 'CFrame')?.v as CF, s = doc.prop(parts[0]!, 'Size')?.v as Vec3; if (!c || !s) return null; const local = this.ed.localSpace || this.ed.tool === 'scale'; if (local) return { frame: c, half: [s[0] / 2, s[1] / 2, s[2] / 2] }; }
    const b = boundsOf(doc, parts)!;
    return { frame: M.at(centre(b)), half: M.scale(M.sub(b.hi, b.lo), 0.5) };
  }
  private snapshot(value: number): Start {
    const doc = this.ed.doc, ids = this.ed.selectedParts, b = boundsOf(doc, ids)!;
    return { parts: ids.map((id) => ({ id, cf: doc.prop(id, 'CFrame')!.v as CF, size: doc.prop(id, 'Size')!.v as Vec3 })), models: this.ed.selection, lo: b.lo, hi: b.hi, frame: this.gizmo.frame, depth: doc.undoDepth, value };
  }
  private beginGizmo(h: Handle, o: Vec3, d: Vec3) {
    this.handle = h;
    this.mode = 'gizmo';
    this.gizmo.highlight(h);
    const v = h.mode === 'rotate' ? (angleOn(this.gizmo.frame, h.axis, o, d) ?? 0) : alongAxis(this.gizmo.spot(h), this.gizmo.axis(h), o, d);
    this.start = { ...this.snapshot(v) };
    this.anchor = this.gizmo.spot(h);
    this.direction = this.gizmo.axis(h);
  }
  private anchor: Vec3 = [0, 0, 0];
  private direction: Vec3 = [0, 1, 0];
  /** Words for the readout next to the handles, such as "+4" or "45°". */
  readout = '';
  private apply(label: string, edit: () => void) {
    const s = this.start!;
    this.ed.attempt(() => this.ed.doc.transact(label, edit));
    this.ed.doc.mergeLast(s.depth);
  }
  private moveGizmo(x: number, y: number) {
    const s = this.start, h = this.handle;
    if (!s || !h) return;
    const { o, d } = this.ray(x, y), doc = this.ed.doc, g = this.ed.snap ? this.ed.gridStep : 0;
    const snap = (v: number, k: number) => (k > 0 ? Math.round(v / k) * k : v);
    if (h.mode === 'move') {
      const by = snap(alongAxis(this.anchor, this.direction, o, d) - s.value, g);
      this.readout = `${by >= 0 ? '+' : ''}${trim(by)}`;
      const shift = M.at(M.scale(this.direction, by));
      this.apply('Move', () => { for (const p of s.parts) doc.setProp(p.id, 'CFrame', pv('CFrame', M.roundCF(M.mul(shift, p.cf)))); });
    } else if (h.mode === 'rotate') {
      const now = angleOn(s.frame, h.axis, o, d);
      if (now === null) return;
      let deg = ((now - s.value) * 180) / Math.PI;
      deg = ((((snap(deg, this.ed.snap ? this.ed.angleStep : 0) + 180) % 360) + 360) % 360) - 180;
      this.readout = `${trim(deg)}°`;
      const c = M.pos(s.frame), turn = M.mul(M.mul(M.at(c), M.axisAngle(this.direction, (deg * Math.PI) / 180)), M.at(M.scale(c, -1)));
      this.apply('Rotate', () => { for (const p of s.parts) doc.setProp(p.id, 'CFrame', pv('CFrame', M.roundCF(M.mul(turn, p.cf)))); });
    } else {
      const raw = alongAxis(this.anchor, this.direction, o, d) - s.value;
      if (s.parts.length === 1) {
        const p = s.parts[0]!, size: Vec3 = [...p.size];
        size[h.axis] = Math.max(0.05, g ? Math.max(g, snap(p.size[h.axis]! + raw, g)) : p.size[h.axis]! + raw);
        if (doc.need(p.id).props.Shape?.v === 0) size.fill(size[h.axis]!);
        const grow = size[h.axis]! - p.size[h.axis]!;
        this.readout = `${trim(size[0])} × ${trim(size[1])} × ${trim(size[2])}`;
        this.apply('Resize', () => doc.setProps(p.id, { Size: pv('Vector3', size.map((v) => Math.round(v * 1e4) / 1e4) as Vec3), CFrame: pv('CFrame', M.roundCF(M.withPos(p.cf, M.add(M.pos(p.cf), M.scale(this.direction, grow / 2))))) }));
      } else {
        const full = s.hi[h.axis]! - s.lo[h.axis]!, k = Math.max(0.05, g ? Math.max(g, snap(full + raw, g)) / full : (full + raw) / full), c = centre({ lo: s.lo, hi: s.hi });
        this.readout = `× ${trim(k)}`;
        this.apply('Resize', () => { for (const p of s.parts) doc.setProps(p.id, { Size: pv('Vector3', M.scale(p.size, k)), CFrame: pv('CFrame', M.roundCF(M.withPos(p.cf, M.add(c, M.scale(M.sub(M.pos(p.cf), c), k))))) }); });
      }
    }
    this.onReadout?.(this.readout, x, y);
  }
  onReadout: ((text: string, x: number, y: number) => void) | null = null;

  // ------------------------------------------------------------ dragging parts over surfaces
  private skip = new Set<string>();
  private beginDrag() { this.start = this.snapshot(0); this.skip = new Set(this.start.parts.map((p) => p.id)); this.grab = this.down.hit ? M.sub(this.down.hit.point, centre({ lo: this.start.lo, hi: this.start.hi })) : [0, 0, 0]; }
  private grab: Vec3 = [0, 0, 0];
  private moveDrag(x: number, y: number) {
    const s = this.start;
    if (!s) return;
    const { o, d } = this.ray(x, y), hit = this.surface(o, d, this.skip);
    if (!hit || hit.t > 1500) return;
    const c = centre({ lo: s.lo, hi: s.hi }), half = M.scale(M.sub(s.hi, s.lo), 0.5), n = hit.normal;
    const main = Math.abs(n[1]) >= Math.abs(n[0]) && Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2, g = this.ed.snap ? this.ed.gridStep : 0;
    const to: Vec3 = [...hit.point];
    for (let i = 0; i < 3; i++) {
      if (i === main) { to[i] = hit.point[i]! + Math.sign(n[i]!) * half[i]!; continue; }
      let v = hit.point[i]! - this.grab[i]!;
      if (g) v = Math.round((v - half[i]!) / g) * g + half[i]!;
      to[i] = v;
    }
    const shift = M.at(M.sub(to, c));
    this.apply('Move', () => { for (const p of s.parts) this.ed.doc.setProp(p.id, 'CFrame', pv('CFrame', M.roundCF(M.mul(shift, p.cf)))); });
  }
  private cancelDrag() { if (this.mode === 'sculpt') this.endSculpt(); this.start = null; this.onMarquee?.(null); }

  // ------------------------------------------------------------ terrain brush
  private showBrush(p: Vec3 | null) { this.brush.visible = !!p; if (p) { this.brush.position.set(...p); this.brush.scale.setScalar(this.ed.terrain.radius); } this.dirty = true; }
  private stroke = false;
  private flatY = 0;
  private lastSculpt = 0;
  private sculptAt(x: number, y: number): boolean {
    const now = performance.now();
    if (this.stroke && now - this.lastSculpt < 40) return true;
    this.lastSculpt = now;
    const { o, d } = this.ray(x, y), h = this.terrainHit(o, d) ?? this.surface(o, d), t = this.ed.terrain;
    if (!h) return false;
    if (!this.stroke) { this.stroke = true; this.flatY = h.point[1]; this.voxels.dirty.clear(); }
    if (this.voxels.empty || (t.tool === 'grow' && !this.terrainHit(o, d))) this.voxels.fillBall([h.point[0], h.point[1] - t.radius * 0.55, h.point[2]], t.radius, t.material);
    else this.voxels.sculpt(t.tool === 'flatten' ? [h.point[0], this.flatY, h.point[2]] : h.point, t.radius, t.tool, t.material, t.strength);
    this.view.setTerrain(this.voxels, [...this.voxels.dirty]);
    this.voxels.dirty.clear();
    this.showBrush(h.point);
    return true;
  }
  private endSculpt() {
    if (!this.stroke) return;
    this.stroke = false;
    this.saveTerrain('Sculpt terrain');
  }
  /** Stores the voxels on the Terrain instance, so terrain is undone and saved like everything else. */
  saveTerrain(label: string) {
    const t = this.terrainId(), v = this.voxels.toBase64();
    if (!t) return;
    this.savedVoxels = v;
    this.view.terrainSaved(v);
    this.ed.doc.transact(label, () => this.ed.doc.setProp(t, VOXEL_PROP, this.voxels.cells ? pv('BinaryString', v) : null));
  }

  // ------------------------------------------------------------ frame
  private drawSelection() {
    const doc = this.tree, pts: number[] = [];
    const box = (c: CF, s: Vec3) => {
      const h = M.scale(s, 0.5), p = (x: number, y: number, z: number) => M.apply(c, [x * (h[0] + 0.03), y * (h[1] + 0.03), z * (h[2] + 0.03)]);
      for (const [a, b] of EDGES) pts.push(...p(...a), ...p(...b));
    };
    let n = 0;
    for (const id of this.ed.selection) {
      const x = doc.get(id);
      if (!x || n++ > 150) continue;
      if (isA(x.cls, 'BasePart') && x.cls !== 'Terrain') box((doc.prop(id, 'CFrame')?.v as CF) ?? M.identity(), (doc.prop(id, 'Size')?.v as Vec3) ?? [1, 1, 1]);
      else if (x.children.length && x.cls !== 'Workspace') { const b = boundsOf(doc, partsUnder(doc, [id])); if (b) box(M.at(centre(b)), M.sub(b.hi, b.lo)); }
    }
    this.outline.visible = pts.length > 0;
    if (pts.length) { this.outline.geometry.dispose(); this.outline.geometry = new LineSegmentsGeometry(); this.outline.geometry.setPositions(pts); }
    const t = this.anim ? 'select' : this.ed.tool, mode: GizmoMode | null = t === 'move' || t === 'rotate' || t === 'scale' ? t : null, f = mode ? this.frameOf(this.ed.selectedParts) : null;
    if (f && !(this.mode === 'gizmo' && mode === 'rotate')) this.gizmo.update(mode, f.frame, f.half, this.studsPerPixel(M.pos(f.frame)));
    else if (!f) this.gizmo.update(null, M.identity(), [1, 1, 1], 1);
  }
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (this.paused) { this.last = performance.now(); return; }
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    if (this.keys.size) {
      const v = new THREE.Vector3((this.keys.has('d') ? 1 : 0) - (this.keys.has('a') ? 1 : 0), 0, (this.keys.has('s') ? 1 : 0) - (this.keys.has('w') ? 1 : 0)).applyQuaternion(this.camera.quaternion);
      v.y += (this.keys.has('e') ? 1 : 0) - (this.keys.has('q') ? 1 : 0);
      this.target.addScaledVector(v, dt * Math.max(24, this.dist * 0.9));
      this.dirty = true;
    }
    if (this.anim && this.anim.model !== this.aloneFor) { this.alone(); this.rebind(); }
    this.anim?.tick(now);
    if (!this.dirty && !this.view.animated) { this.last = now; return; }
    this.fps = this.fps * 0.9 + (1 / Math.max(dt, 1e-3)) * 0.1;
    this.last = now;
    this.dirty = false;
    this.frame(dt);
  };
  frame(dt = 0) {
    this.aim();
    this.drawSelection();
    this.grid.visible = this.view.gridVisible;
    this.grid.position.set(this.target.x, 0.03, this.target.z);
    this.grid.scale.setScalar(Math.max(this.dist * 8, 400));
    (this.grid.material as THREE.ShaderMaterial).uniforms.uStep!.value = this.dist > 260 ? 20 : this.dist > 60 ? 4 : 1;
    if (this.ed.tool !== 'terrain') this.brush.visible = false;
    this.view.render(this.camera, this.target, dt, Math.min(420, Math.max(60, this.dist * 1.9)));
  }
  dispose() { cancelAnimationFrame(this.raf); for (const f of this.off) f(); this.view.dispose(); }
}
const trim = (v: number) => String(Math.round(v * 100) / 100);
type P3 = [number, number, number];
const EDGES: [P3, P3][] = [];
for (const a of [-1, 1]) for (const b of [-1, 1]) EDGES.push([[-1, a, b], [1, a, b]], [[a, -1, b], [a, 1, b]], [[a, b, -1], [a, b, 1]]);
