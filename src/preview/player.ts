import * as THREE from 'three';
import type { SceneDoc } from '@/scene/doc';
import { GuiDom } from '@/scene/gui/dom';
import { reader } from '@/scene/gui/layout';
import { isA } from '@/scene/reflection';
import { SceneView } from '@/scene/render/view';
import { type CFrameArray as CF, pv, type Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import { type OutLine, type PlayHost, PlaySession } from './session';
import type { HostOp } from './vm';

export interface Prompt { id: string; action: string; object: string; hold: number }
export interface Hud {
  health: number; max: number; dead: boolean;
  tools: { id: string; name: string; on: boolean }[];
  board: { name: string; stats: [string, string][] }[];
  prompt: Prompt | null;
  buttons: { name: string; title: string }[];
  notice: { title: string; text: string } | null;
  fps: number; parts: number; memory: number; time: number;
}
export interface PlayerOptions { store: PlayHost['store']; out(l: OutLine): void; image(uri: string): string | null; imageEl(uri: string): CanvasImageSource | null; hud(h: Hud): void; touch: boolean; name: string }

const LIMBS: Record<string, { hinge: Vec3; phase: number; swing: number }> = {
  'Left Arm': { hinge: [0, 0.5, 0], phase: Math.PI, swing: 0.9 }, 'Right Arm': { hinge: [0, 0.5, 0], phase: 0, swing: 0.9 }, 'Left Leg': { hinge: [0, 1, 0], phase: 0, swing: 0.8 }, 'Right Leg': { hinge: [0, 1, 0], phase: Math.PI, swing: 0.8 },
};

/** Runs a play-test on screen: draws it, follows the player with the camera and turns touches and keys into input. */
export class Player {
  session!: PlaySession;
  private view: SceneView;
  private cam = new THREE.PerspectiveCamera(70, 1, 0.2, 5000);
  private yaw = 0; private pitch = 0.28; private dist = 14;
  private focus = new THREE.Vector3(0, 4, 0);
  private gui!: GuiDom;
  private raf = 0; private last = 0; private hudAt = 0;
  private keys = new Set<string>();
  private stick: [number, number] = [0, 0];
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number; type: string; button: number }>();
  private pinch = 0;
  private terrain = -1;
  private off: (() => void)[] = [];
  private actions = new Map<string, { title: string; button: boolean }>();
  private notice: Hud['notice'] = null;
  private holding: { id: string; since: number } | null = null;
  private guiDirty = true;
  private frames = 0; private fps = 0; private fpsAt = 0;
  private stopped = false;

  constructor(private canvas: HTMLCanvasElement, private overlay: HTMLElement, private o: PlayerOptions) { this.view = new SceneView(canvas); this.view.gridVisible = false; this.view.image = o.imageEl; }

  async start(doc: SceneDoc) {
    const host: PlayHost = {
      out: (l) => this.o.out(l), store: this.o.store,
      view: {
        size: () => [this.canvas.clientWidth, this.canvas.clientHeight], ray: (x, y) => this.ray(x, y), camera: () => this.cameraCF(),
        project: (p) => { const v = new THREE.Vector3(...p).project(this.cam), d = this.cam.position.distanceTo(new THREE.Vector3(...p)); return [((v.x + 1) / 2) * this.canvas.clientWidth, ((1 - v.y) / 2) * this.canvas.clientHeight, v.z < 1 ? d : -d, v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1]; },
        gui: (id) => this.gui?.rect(id) ?? [0, 0, 0, 0],
      },
      event: (op) => this.event(op),
    };
    this.session = await PlaySession.start(doc, host, { touch: this.o.touch, playerName: this.o.name });
    if (this.stopped) { this.session.stop(); return; }
    this.gui = new GuiDom(this.session.clientTree, { fire: (id, k, extra) => { this.session.gui(id, k, extra); this.guiDirty = true; } }, this.o.image);
    this.overlay.appendChild(this.gui.root);
    this.view.bind(this.session.clientTree, this.session.clientTree.walk());
    this.session.clientTree.drain();
    this.listen();
    this.last = performance.now();
    this.loop();
  }
  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.gui?.dispose();
    this.session?.stop();
    this.view.dispose();
  }

  private event(op: HostOp) {
    if (op.op === 'action') { if (op.on) this.actions.set(op.name, { title: op.title ?? this.actions.get(op.name)?.title ?? op.name, button: op.button ?? this.actions.get(op.name)?.button ?? false }); else this.actions.delete(op.name); }
    else if (op.op === 'notify') { const n = { title: op.title, text: op.text }; this.notice = n; setTimeout(() => { if (this.notice === n) this.notice = null; }, op.t * 1000); }
    else if (op.op === 'sound' && op.k === 'play') this.once('sound', 'Sounds are stored on Roblox’s servers, so the preview is silent. They play in Roblox.');
    else if (op.op === 'kick') this.notice = { title: 'Kicked', text: op.v };
    else if (op.op === 'focus') (this.overlay.querySelector(`[data-gui="${CSS.escape(op.id)}"] input`) as HTMLInputElement | null)?.focus();
  }
  private said = new Set<string>();
  private once(k: string, text: string) { if (!this.said.has(k)) { this.said.add(k); this.o.out({ level: 'info', text, script: '', trace: '', side: 'client', at: this.session?.time ?? 0 }); } }

  // ------------------------------------------------------------ camera
  private ray(x: number, y: number): { o: Vec3; d: Vec3 } {
    const r = new THREE.Raycaster();
    r.setFromCamera(new THREE.Vector2((x / this.canvas.clientWidth) * 2 - 1, 1 - (y / this.canvas.clientHeight) * 2), this.cam);
    return { o: r.ray.origin.toArray() as Vec3, d: r.ray.direction.toArray() as Vec3 };
  }
  private cameraCF(): CF { const e = this.cam.matrixWorld.elements; return [e[12]!, e[13]!, e[14]!, e[0]!, e[4]!, e[8]!, e[1]!, e[5]!, e[9]!, e[2]!, e[6]!, e[10]!].map((v) => Math.round(v * 1e4) / 1e4) as CF; }
  private scripted(): CF | null {
    const t = this.session.clientTree, ws = t.service('Workspace'), c = ws && t.childOfClass(ws.id, 'Camera');
    if (!c) return null;
    this.cam.fov = (t.prop(c.id, 'FieldOfView')?.v as number) ?? 70;
    return (t.prop(c.id, 'CameraType')?.v as number) === 6 ? ((t.prop(c.id, 'CFrame')?.v as CF) ?? null) : null;
  }
  private aim(dt: number) {
    const own = this.scripted(), a = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    if (own) { this.cam.position.set(own[0], own[1], own[2]); const q = M.toQuat(own); this.cam.quaternion.set(q.x, q.y, q.z, q.w); this.focus.set(own[0] - own[5] * 20, own[1] - own[8] * 20, own[2] - own[11] * 20); }
    else {
      const c = this.session.character();
      if (c) { const p = c.body.translation(); const k = 1 - Math.exp(-dt * 24); this.focus.x += (p.x - this.focus.x) * k; this.focus.z += (p.z - this.focus.z) * k; this.focus.y += (p.y + 1.5 - this.focus.y) * (1 - Math.exp(-dt * 16)); if (this.focus.distanceTo(new THREE.Vector3(p.x, p.y, p.z)) > 40) this.focus.set(p.x, p.y + 1.5, p.z); }
      const cp = Math.cos(this.pitch), back: Vec3 = [Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp];
      let d = this.dist;
      // Pull in front of whatever stands between the camera and the player.
      const h = d > 1 && this.session.physics.ray(this.focus.toArray() as Vec3, M.scale(back, d), { exclude: true, solid: true, ids: c ? [c.model] : [] });
      if (h) { const n = this.session.clientTree.get(h.id); if ((n && (this.session.clientTree.prop(n.id, 'Transparency')?.v as number) < 0.25) || !n) d = Math.max(0.6, h.t - 0.4); }
      this.cam.position.set(this.focus.x + back[0] * d, this.focus.y + back[1] * d, this.focus.z + back[2] * d);
      this.cam.lookAt(this.focus);
      this.hideSelf(d < 1.2);
    }
    this.cam.aspect = a;
    this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld();
  }
  private inside = false;
  private hideSelf(on: boolean) {
    const c = this.session.character();
    if (on === this.inside && !on) return;
    this.inside = on;
    this.view.parts.hidden.clear();
    if (c) for (const id of c.limbs.keys()) { if (on) this.view.parts.hidden.add(id); this.session.clientTree.touched.add(id); }
  }

  // ------------------------------------------------------------ input
  private listen() {
    const c = this.canvas, on = (t: EventTarget, k: string, f: (e: never) => void, o?: AddEventListenerOptions) => { t.addEventListener(k, f as EventListener, o); this.off.push(() => t.removeEventListener(k, f as EventListener, o)); };
    const at = (e: PointerEvent): [number, number] => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const kind = (e: { type: string; button: number }) => (e.type === 'touch' ? 'Touch' : e.button === 2 ? 'MouseButton2' : 'MouseButton1') as 'Touch';
    on(c, 'pointerdown', (e: PointerEvent) => {
      const [x, y] = at(e);
      try { c.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      this.pointers.set(e.pointerId, { x, y, sx: x, sy: y, t: performance.now(), type: e.pointerType, button: e.button });
      if (this.pointers.size === 2) this.pinch = this.gap();
      this.session.input({ type: kind({ type: e.pointerType, button: e.button }), state: 'Begin', x, y });
    });
    on(c, 'pointermove', (e: PointerEvent) => {
      const [x, y] = at(e), p = this.pointers.get(e.pointerId);
      if (!p) { this.session.input({ type: 'MouseMovement', state: 'Change', x, y }); return; }
      const dx = x - p.x, dy = y - p.y;
      p.x = x; p.y = y;
      if (this.pointers.size >= 2) { const g = this.gap(); if (this.pinch && g) this.dist = Math.max(0.5, Math.min(120, (this.dist * this.pinch) / g)); this.pinch = g; return; }
      if (p.type !== 'mouse' || p.button === 2 || this.dist < 1.2) { this.yaw -= dx * 0.0058; this.pitch = Math.max(-1.35, Math.min(1.45, this.pitch + dy * 0.0058)); }
      this.session.input({ type: p.type === 'touch' ? 'Touch' : 'MouseMovement', state: 'Change', x, y });
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const [x, y] = at(e);
      this.pointers.delete(e.pointerId);
      this.session.input({ type: kind(p), state: 'End', x, y });
      if (Math.hypot(x - p.sx, y - p.sy) < 10 && performance.now() - p.t < 350 && p.button !== 2) this.click(x, y);
    };
    on(c, 'pointerup', up); on(c, 'pointercancel', up);
    on(c, 'contextmenu', (e: Event) => e.preventDefault());
    on(c, 'wheel', (e: WheelEvent) => { e.preventDefault(); this.dist = Math.max(0.5, Math.min(120, this.dist * Math.exp(e.deltaY * 0.0015))); }, { passive: false });
    const key = (e: KeyboardEvent, state: 'Begin' | 'End') => {
      if ((e.target as HTMLElement).closest?.('input,textarea') || e.metaKey || e.repeat) return;
      const name = KEYS[e.code] ?? (/^Key([A-Z])$/.exec(e.code)?.[1] ?? '');
      if (!name) return;
      if (state === 'Begin') this.keys.add(name); else this.keys.delete(name);
      if (name === 'Space' || name.length > 1) e.preventDefault();
      if (state === 'Begin') { const n = '1234567890'.indexOf(e.key); if (n >= 0 && /^Digit/.test(e.code)) { const t = this.tools()[n]; if (t) this.session.equip(t.id); } }
      const pr = this.prompt;
      if (name === 'E' && pr) { if (state === 'Begin') this.hold(pr.id); else this.release(); }
      this.session.input({ type: 'Keyboard', state, key: name });
    };
    on(window, 'keydown', ((e: KeyboardEvent) => key(e, 'Begin')) as never); on(window, 'keyup', ((e: KeyboardEvent) => key(e, 'End')) as never);
    on(window, 'blur', (() => { this.keys.clear(); this.stick = [0, 0]; }) as never);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(c);
    this.off.push(() => ro.disconnect());
    this.resize();
  }
  private gap() { const [a, b] = [...this.pointers.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; }
  private resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (w && h) { this.view.resize(w, h, Math.min(devicePixelRatio || 1, 2)); this.guiDirty = true; } }
  /** x right, y forward, −1 to 1. */
  setStick(x: number, y: number) { this.stick = [x, y]; }
  jump() { this.session.jump(); this.session.input({ type: 'Keyboard', state: 'Begin', key: 'Space' }); this.session.input({ type: 'Keyboard', state: 'End', key: 'Space' }); }
  equip(id: string) { this.session.equip(id); }
  action(name: string, state: 'Begin' | 'End') { this.session.action(name, state); }
  hold(id: string) {
    const t = this.session.clientTree, d = (t.prop(id, 'HoldDuration')?.v as number) ?? 0;
    if (d <= 0) { this.session.act(id, 'Triggered'); this.session.act(id, 'TriggerEnded'); return; }
    this.holding = { id, since: this.session.time };
  }
  release() { this.holding = null; }
  private click(x: number, y: number) {
    const r = this.ray(x, y), c = this.session.character(), h = this.session.physics.ray(r.o, M.scale(r.d, 500), { exclude: true, ids: c ? [c.model] : [] });
    if (!h) return;
    const t = this.session.clientTree;
    for (let n = t.get(h.id); n && n.cls !== 'Workspace'; n = n.parent ? t.get(n.parent) : undefined) {
      const cd = t.childOfClass(n.id, 'ClickDetector');
      if (cd) { const max = (t.prop(cd.id, 'MaxActivationDistance')?.v as number) ?? 32; const p = c?.body.translation(); if (!p || Math.hypot(p.x - h.p[0], p.y - h.p[1], p.z - h.p[2]) <= max) this.session.act(cd.id, 'MouseClick'); return; }
    }
  }

  // ------------------------------------------------------------ what the screen shows
  private prompt: Prompt | null = null;
  private findPrompt(): Prompt | null {
    const t = this.session.clientTree, c = this.session.character();
    if (!c) return null;
    const me = c.body.translation(), p = reader(t);
    let best: Prompt | null = null, near = Infinity;
    for (const id of this.prompts) {
      const n = t.get(id);
      if (!n) { this.prompts.delete(id); continue; }
      if (!n.parent || !p(id, 'Enabled', true)) continue;
      let par = t.get(n.parent), cf: CF | undefined;
      if (par?.cls === 'Attachment') { const up = par.parent ? (t.prop(par.parent, 'CFrame')?.v as CF | undefined) : undefined; cf = up && M.mul(up, (t.prop(par.id, 'CFrame')?.v as CF) ?? M.identity()); }
      else if (par && isA(par.cls, 'BasePart')) cf = t.prop(par.id, 'CFrame')?.v as CF;
      else if (par?.cls === 'Model') { const pp = t.prop(par.id, 'PrimaryPart')?.v as string | null, x = pp ? t.get(pp) : t.children(par.id).find((k) => isA(k.cls, 'BasePart')); par = x; cf = x && (t.prop(x.id, 'CFrame')?.v as CF); }
      if (!cf || t.top(id)?.cls !== 'Workspace') continue;
      const d = Math.hypot(cf[0] - me.x, cf[1] - me.y, cf[2] - me.z);
      if (d <= p(id, 'MaxActivationDistance', 10) && d < near) { near = d; best = { id, action: p(id, 'ActionText', 'Interact'), object: p(id, 'ObjectText', ''), hold: this.holding?.id === id ? Math.min(1, (this.session.time - this.holding.since) / Math.max(0.01, p(id, 'HoldDuration', 0))) : 0 }; }
    }
    return best;
  }
  private prompts = new Set<string>();
  private tools() {
    const t = this.session.clientTree, pl = this.session.playerId, bp = pl && t.childOfClass(pl, 'Backpack'), c = this.session.character();
    const out = [...(bp ? t.children(bp.id) : [])].filter((n) => n.cls === 'Tool').map((n) => ({ id: n.id, name: n.name, on: false }));
    if (c) out.push(...t.children(c.model).filter((n) => n.cls === 'Tool').map((n) => ({ id: n.id, name: n.name, on: true })));
    return out.sort((a, b) => (a.id < b.id ? -1 : 1));
  }
  private hud(): Hud {
    const t = this.session.clientTree, c = this.session.character(), h = c ? t.get(c.humanoid) : undefined, max = h ? ((t.prop(h.id, 'MaxHealth')?.v as number) ?? 100) : 100;
    const pls = t.service('Players');
    return {
      health: h ? ((h.props.Health?.v as number | undefined) ?? max) : 0, max, dead: !c || c.dead, tools: this.tools(), prompt: this.prompt, notice: this.notice,
      board: (pls ? t.children(pls.id) : []).filter((p) => p.cls === 'Player').map((p) => { const ls = t.childNamed(p.id, 'leaderstats'); return { name: p.name, stats: ls ? t.children(ls.id).map((s): [string, string] => [s.name, String(t.prop(s.id, 'Value')?.v ?? '')]) : [] }; }),
      buttons: [...this.actions].filter(([, a]) => a.button).map(([name, a]) => ({ name, title: a.title })), fps: Math.round(this.fps), parts: this.view.parts.drawn, memory: this.session.memory, time: this.session.time,
    };
  }

  /** Swings arms and legs. Real animations live on Roblox's servers; this stands in for the default walk. */
  private animate() {
    const s = this.session, t = s.clientTree;
    for (const c of s.physics.characters.values()) {
      const root = t.get(c.root), rc = root && (t.prop(c.root, 'CFrame')?.v as CF | undefined);
      if (!rc || c.dead) continue;
      const pace = Math.min(1, c.speed / 14), w = s.time * (7 + c.speed * 0.28);
      for (const [id, l] of c.limbs) {
        const n = t.get(id), k = n && LIMBS[n.name];
        if (!n || !k) continue;
        const held = n.name === 'Right Arm' && t.children(n.id).some((x) => x.name === 'RightGrip');
        const a = held ? Math.PI / 2 : c.seat ? (n.name.endsWith('Leg') ? Math.PI / 2 : 0.5) : !c.grounded ? (n.name.endsWith('Arm') ? 2.7 : 0.15) : Math.sin(w + k.phase) * k.swing * pace + (pace < 0.05 && n.name.endsWith('Arm') ? Math.sin(s.time * 1.6) * 0.04 : 0);
        const turn = M.mul(M.mul(M.at(k.hinge), M.axisAngle([1, 0, 0], a)), M.at(M.scale(k.hinge, -1)));
        t.set(id, 'CFrame', pv('CFrame', M.mul(M.mul(rc, l.local), turn)));
        if (held) for (const [hid, hl] of c.limbs) if (hid !== id && t.get(hid)?.parent && t.get(t.get(hid)!.parent!)?.cls === 'Tool') t.set(hid, 'CFrame', pv('CFrame', M.mul(M.mul(M.mul(rc, l.local), turn), M.mul(M.inverse(l.local), hl.local))));
      }
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    try { this.tick(dt); } catch (e) { cancelAnimationFrame(this.raf); this.o.out({ level: 'error', text: `The preview stopped: ${e instanceof Error ? e.message : String(e)}`, script: 'StudioR', trace: '', side: 'server', at: 0 }); console.error(e); }
    this.frames++;
    if (now - this.fpsAt > 1000) { this.fps = (this.frames * 1000) / (now - this.fpsAt); this.frames = 0; this.fpsAt = now; }
  };
  tick(dt: number) {
    const s = this.session, k = this.keys;
    const x = (k.has('D') || k.has('Right') ? 1 : 0) - (k.has('A') || k.has('Left') ? 1 : 0) + this.stick[0], y = (k.has('W') || k.has('Up') ? 1 : 0) - (k.has('S') || k.has('Down') ? 1 : 0) + this.stick[1];
    const l = Math.max(1, Math.hypot(x, y)), sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    s.move([(x * cos - y * sin) / l, 0, (-x * sin - y * cos) / l]);
    if (k.has('Space')) s.jump();
    s.advance(dt);
    if (this.holding && this.prompt?.id === this.holding.id) { const need = (s.clientTree.prop(this.holding.id, 'HoldDuration')?.v as number) ?? 0; if (s.time - this.holding.since >= need) { const id = this.holding.id; this.holding = null; s.act(id, 'Triggered'); s.act(id, 'TriggerEnded'); } }
    this.animate();
    if (s.terrainVersion !== this.terrain) { this.terrain = s.terrainVersion; this.view.setTerrain(s.voxels, null); }
    this.aim(dt);
    const c = s.clientTree.drain();
    for (const id of c.touched) { const n = s.clientTree.get(id); if (!n) continue; if (n.cls === 'ProximityPrompt') this.prompts.add(id); else if (isA(n.cls, 'GuiBase') || isA(n.cls, 'UIBase')) this.guiDirty = true; }
    if (c.structural) this.guiDirty = true;
    this.view.sync(c);
    const pg = s.playerId ? s.clientTree.childOfClass(s.playerId, 'PlayerGui') : undefined;
    if ((this.guiDirty || this.gui.dirty) && pg) { this.guiDirty = this.gui.dirty = false; this.gui.update(pg.id, this.canvas.clientWidth, this.canvas.clientHeight); }
    this.view.render(this.cam, this.focus, dt, 130);
    if (performance.now() - this.hudAt > 120) { this.hudAt = performance.now(); this.prompt = this.findPrompt(); this.o.hud(this.hud()); }
  }
}
const KEYS: Record<string, string> = { Space: 'Space', ShiftLeft: 'LeftShift', ShiftRight: 'RightShift', ControlLeft: 'LeftControl', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return', Escape: 'Escape', Tab: 'Tab', Digit1: 'One', Digit2: 'Two', Digit3: 'Three', Digit4: 'Four', Digit5: 'Five', Digit6: 'Six', Digit7: 'Seven', Digit8: 'Eight', Digit9: 'Nine', Digit0: 'Zero', Backspace: 'Backspace' };
