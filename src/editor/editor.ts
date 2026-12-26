import { useCallback, useSyncExternalStore } from 'react';
import type { DocChange, Node } from '@/scene/doc';
import { ROOT, type SceneDoc } from '@/scene/doc';
import { newPlace } from '@/scene/template';
import { isA } from '@/scene/reflection';
import { boundsOf, centre, partsUnder } from '@/scene/pick';
import { type CFrameArray, pv, type Props, type PropValue, type Vec3 } from '@/scene/values/types';
import * as M from '@/shared/cframe';
import { AnimateStage } from './animate';

export type Tool = 'select' | 'move' | 'rotate' | 'scale' | 'terrain';
export type TerrainTool = 'grow' | 'erode' | 'smooth' | 'flatten' | 'paint';
export type InsertKind = 'Block' | 'Ball' | 'Cylinder' | 'Wedge' | 'CornerWedge' | 'Truss' | 'SpawnLocation' | 'Seat';
export type PanelName = 'explorer' | 'properties' | 'ai' | 'output' | 'insert' | 'terrain' | 'code' | 'publish' | 'menu' | 'docs' | null;

const PARTS: Record<InsertKind, { cls: string; name: string; size: Vec3; props?: Props }> = {
  Block: { cls: 'Part', name: 'Part', size: [4, 4, 4] },
  Ball: { cls: 'Part', name: 'Ball', size: [4, 4, 4], props: { Shape: pv('token', 0) } },
  Cylinder: { cls: 'Part', name: 'Cylinder', size: [4, 4, 4], props: { Shape: pv('token', 2) } },
  Wedge: { cls: 'WedgePart', name: 'Wedge', size: [4, 4, 4] },
  CornerWedge: { cls: 'CornerWedgePart', name: 'CornerWedge', size: [4, 4, 4] },
  Truss: { cls: 'TrussPart', name: 'Truss', size: [2, 12, 2] },
  SpawnLocation: { cls: 'SpawnLocation', name: 'SpawnLocation', size: [12, 1, 12], props: { Neutral: pv('bool', true) } },
  Seat: { cls: 'Seat', name: 'Seat', size: [4, 1, 4] },
};

export interface OutputLine { level: 'print' | 'warn' | 'error' | 'info'; text: string; from: string; at: number }

/** Everything the interface shares: the open place, what is selected, which tool is on. */
export class Editor {
  doc: SceneDoc = newPlace('Untitled');
  projectId: string | null = null;
  selection: string[] = [];
  tool: Tool = 'select';
  localSpace = false;
  snap = true;
  gridStep = 1;
  angleStep = 15;
  ortho = false;
  collisions = true;
  terrain: { tool: TerrainTool; radius: number; strength: number; material: string } = { tool: 'grow', radius: 12, strength: 0.4, material: 'Grass' };
  panel: PanelName = null;
  openScripts: string[] = [];
  activeScript: string | null = null;
  playing = false;
  publishing = false;
  /** What the middle of the screen shows: the 3D world, the game's interface, or the animation editor. */
  stage: 'world' | 'gui' | 'animate' = 'world';
  anim: AnimateStage | null = null;
  output: OutputLine[] = [];
  toastText: { text: string; kind: 'ok' | 'bad' | 'info'; key: number } | null = null;
  clipboard: Node[][] = [];
  private version = 0;
  private listeners = new Set<() => void>();
  private docListeners = new Set<(c: DocChange) => void>();
  private off = () => {};
  /** Set by the viewport, so commands can place things where the person is looking. */
  lookPoint: () => Vec3 = () => [0, 0, 0];
  focusView: (ids: string[], distance?: number) => void = () => {};

  setStage(s: Editor['stage']) { this.stage = s; this.anim = s === 'animate' ? (this.anim ?? new AnimateStage(this)) : null; this.bump(); }

  constructor() { this.attach(); }
  private attach() {
    this.off();
    this.off = this.doc.subscribe((c) => {
      if (c.removed.size) {
        this.selection = this.selection.filter((id) => this.doc.has(id));
        this.openScripts = this.openScripts.filter((id) => this.doc.has(id));
        if (this.activeScript && !this.doc.has(this.activeScript)) this.activeScript = this.openScripts[this.openScripts.length - 1] ?? null;
      }
      for (const l of [...this.docListeners]) l(c);
      this.bump();
    });
  }
  /** Swaps in another place. */
  open(doc: SceneDoc, projectId: string | null) {
    this.doc = doc;
    this.projectId = projectId;
    this.selection = []; this.openScripts = []; this.activeScript = null; this.output = []; this.stage = 'world'; this.anim = null;
    this.attach();
    const c: DocChange = { touched: new Set([...doc.all()].map((n) => n.id)), removed: new Set(), structural: true, reset: true };
    for (const l of [...this.docListeners]) l(c);
    this.bump();
  }
  onDoc(fn: (c: DocChange) => void) { this.docListeners.add(fn); return () => { this.docListeners.delete(fn); }; }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  bump() { this.version++; for (const l of [...this.listeners]) l(); }
  set(patch: Partial<Pick<Editor, 'tool' | 'localSpace' | 'snap' | 'gridStep' | 'angleStep' | 'ortho' | 'collisions' | 'terrain' | 'panel' | 'activeScript' | 'openScripts' | 'playing' | 'publishing'>>) { Object.assign(this, patch); this.bump(); }
  toast(text: string, kind: 'ok' | 'bad' | 'info' = 'info') { this.toastText = { text, kind, key: Date.now() }; this.bump(); }
  log(line: Omit<OutputLine, 'at'>) { this.output.push({ ...line, at: Date.now() }); if (this.output.length > 1500) this.output.splice(0, 300); this.bump(); }
  /** Runs an edit and shows what went wrong, if anything, instead of failing silently. */
  attempt<T>(fn: () => T): T | undefined { try { return fn(); } catch (e) { this.toast(e instanceof Error ? e.message : String(e), 'bad'); return undefined; } }

  // ------------------------------------------------------------ selection
  select(ids: string[], add = false) {
    const next = add ? [...this.selection.filter((x) => !ids.includes(x)), ...ids.filter((x) => !this.selection.includes(x))] : ids;
    if (next.join() === this.selection.join()) return;
    this.selection = next.filter((id) => id !== ROOT && this.doc.has(id));
    this.bump();
  }
  /** Tapping a part selects the model it belongs to, unless told to reach inside. */
  outermost(id: string): string {
    let out = id;
    for (let n = this.doc.get(id); n?.parent; n = this.doc.get(n.parent)) { if (n.cls === 'Model' || n.cls === 'Tool' || n.cls === 'Accessory') out = n.id; if (n.cls === 'Workspace') break; }
    return out;
  }
  get selectedParts() { return partsUnder(this.doc, this.selection); }

  // ------------------------------------------------------------ making things
  /** Where new things go: beside the selection's parent when that is in the world, else the workspace. */
  targetParent(): string {
    const ws = this.doc.service('Workspace')!.id, one = this.selection.length === 1 ? this.doc.get(this.selection[0]!) : undefined;
    if (one && (one.cls === 'Folder' || one.cls === 'Model') && (one.id === ws || this.doc.isAncestor(ws, one.id))) return one.id;
    return ws;
  }
  insertPart(kind: InsertKind) {
    const k = PARTS[kind], at = this.lookPoint(), y = Math.max(at[1], 0) + k.size[1] / 2, g = this.snap ? this.gridStep : 0.01;
    const p: Vec3 = [Math.round(at[0] / g) * g, y, Math.round(at[2] / g) * g];
    this.doc.transact(`Insert ${k.name}`, () => {
      const id = this.doc.create(k.cls, this.targetParent(), { name: k.name, props: { ...k.props, Size: pv('Vector3', k.size), CFrame: pv('CFrame', M.at(p)), Anchored: pv('bool', true), Color: pv('Color3uint8', [163, 162, 165]), Material: pv('token', 256), TopSurface: pv('token', 0), BottomSurface: pv('token', 0) } });
      this.selection = [id];
    });
  }
  /** Adds any class where it makes sense: scripts to their services, joints and lights into the selected part. */
  insert(cls: string, parent?: string, init: { name?: string; props?: Props } = {}): string | undefined {
    return this.attempt(() => this.doc.transact(`Insert ${cls}`, () => {
      const to = parent ?? this.naturalParent(cls);
      const props: Props = { ...init.props };
      if (isA(cls, 'BasePart') && !props.CFrame) { const at = this.lookPoint(); props.CFrame = pv('CFrame', M.at([Math.round(at[0]), Math.round(at[1]) + 2, Math.round(at[2])])); props.Anchored = pv('bool', true); }
      if (isA(cls, 'LuaSourceContainer') && !props.Source) props.Source = pv('ProtectedString', cls === 'ModuleScript' ? 'local module = {}\n\nreturn module\n' : 'print("Hello world!")\n');
      if (isA(cls, 'JointInstance') || isA(cls, 'WeldConstraint') || isA(cls, 'NoCollisionConstraint')) { const parts = this.selection.filter((s) => isA(this.doc.need(s).cls, 'BasePart')); if (parts[0]) props.Part0 = pv('Ref', parts[0]); if (parts[1]) props.Part1 = pv('Ref', parts[1]); }
      const id = this.doc.create(cls, to, { ...(init.name ? { name: init.name } : {}), props });
      this.selection = [id];
      return id;
    }));
  }
  naturalParent(cls: string): string {
    const d = this.doc, svc = (n: string) => d.service(n)?.id ?? d.service('Workspace')!.id, one = this.selection.length === 1 ? this.selection[0]! : null;
    if (one && d.has(one) && !(isA(cls, 'BasePart') || cls === 'Model')) return one;
    if (cls === 'Script') return svc('ServerScriptService');
    if (cls === 'LocalScript') return d.children(svc('StarterPlayer')).find((c) => c.cls === 'StarterPlayerScripts')?.id ?? svc('StarterPlayer');
    if (cls === 'ModuleScript' || cls === 'RemoteEvent' || cls === 'RemoteFunction' || cls === 'BindableEvent') return svc('ReplicatedStorage');
    if (isA(cls, 'LayerCollector')) return svc('StarterGui');
    if (isA(cls, 'PostEffect') || cls === 'Atmosphere' || cls === 'Sky') return svc('Lighting');
    return this.selection.length && !(isA(cls, 'BasePart') || cls === 'Model') ? this.selection[0]! : this.targetParent();
  }

  // ------------------------------------------------------------ changing things
  private top() { return this.doc.topmost(this.selection).filter((id) => { const n = this.doc.get(id); return n && n.parent !== ROOT; }); }
  remove() {
    const ids = this.top();
    if (!ids.length) { if (this.selection.length) this.toast('Services cannot be deleted', 'bad'); return; }
    this.doc.transact(ids.length > 1 ? `Delete ${ids.length} items` : `Delete ${this.doc.need(ids[0]!).name}`, () => ids.forEach((id) => this.doc.remove(id)));
  }
  copy() { const ids = this.top(); this.clipboard = this.doc.copyNodes(ids); if (ids.length) this.toast(`Copied ${ids.length} item${ids.length > 1 ? 's' : ''}`); }
  cut() { this.copy(); this.remove(); }
  paste() {
    if (!this.clipboard.length) return;
    this.attempt(() => this.doc.transact('Paste', () => { this.selection = this.doc.paste(this.clipboard, this.targetParent()); }));
  }
  duplicate() {
    const ids = this.top();
    if (!ids.length) return;
    this.doc.transact('Duplicate', () => { const made: string[] = []; for (const id of ids) made.push(...this.doc.paste(this.doc.copyNodes([id]), this.doc.need(id).parent!)); this.selection = made; });
  }
  group(cls: 'Model' | 'Folder' = 'Model') {
    const ids = this.top();
    if (!ids.length) return;
    this.doc.transact('Group', () => {
      const g = this.doc.create(cls, this.doc.need(ids[0]!).parent!);
      for (const id of ids) this.doc.move(id, g);
      const first = this.doc.children(g).find((c) => isA(c.cls, 'BasePart'));
      if (cls === 'Model' && first) this.doc.setProp(g, 'PrimaryPart', pv('Ref', first.id));
      this.selection = [g];
    });
  }
  ungroup() {
    const ids = this.top().filter((id) => ['Model', 'Folder'].includes(this.doc.need(id).cls));
    if (!ids.length) return;
    this.doc.transact('Ungroup', () => { const out: string[] = []; for (const id of ids) { const n = this.doc.need(id); for (const c of [...n.children]) { this.doc.move(c, n.parent!); out.push(c); } this.doc.remove(id); } this.selection = out; });
  }
  setProp(name: string, v: PropValue | null, ids = this.selection) {
    this.attempt(() => this.doc.transact(`Set ${name}`, () => { for (const id of ids) if (this.doc.has(id)) this.doc.setProp(id, name, v); }));
  }
  /** Applies a rigid move to every selected part. */
  transform(parts: string[], by: CFrameArray, label = 'Move') {
    this.doc.transact(label, () => { for (const id of parts) this.doc.setProp(id, 'CFrame', pv('CFrame', M.roundCF(M.mul(by, this.doc.prop(id, 'CFrame')!.v as CFrameArray)))); });
  }
  nudge(d: Vec3) { const p = this.selectedParts; if (p.length) this.transform(p, M.at(M.scale(d, this.snap ? this.gridStep : 0.1))); }
  turn(axis: Vec3, degrees: number) {
    const p = this.selectedParts, b = boundsOf(this.doc, p);
    if (!b) return;
    const c = centre(b);
    this.transform(p, M.mul(M.mul(M.at(c), M.axisAngle(axis, (degrees * Math.PI) / 180)), M.at([-c[0], -c[1], -c[2]])), 'Rotate');
  }
  dropToGround() {
    const p = this.selectedParts, b = boundsOf(this.doc, p);
    if (b) this.transform(p, M.at([0, -b.lo[1], 0]), 'Drop to ground');
  }
  align(axis: 0 | 1 | 2, how: 'min' | 'mid' | 'max') {
    const items = this.top().map((id) => ({ parts: partsUnder(this.doc, [id]) })).map((x) => ({ ...x, b: boundsOf(this.doc, x.parts)! })).filter((x) => x.b);
    if (items.length < 2) return;
    const at = (b: { lo: Vec3; hi: Vec3 }) => (how === 'min' ? b.lo[axis] : how === 'max' ? b.hi[axis] : (b.lo[axis] + b.hi[axis]) / 2), to = at(items[0]!.b);
    this.doc.transact('Align', () => { for (const i of items.slice(1)) { const d: Vec3 = [0, 0, 0]; d[axis] = to - at(i.b); this.transform(i.parts, M.at(d)); } });
  }

  // ------------------------------------------------------------ scripts
  openScript(id: string) {
    if (!this.openScripts.includes(id)) this.openScripts = [...this.openScripts, id];
    this.activeScript = id;
    this.bump();
  }
  closeScript(id: string) {
    this.openScripts = this.openScripts.filter((x) => x !== id);
    if (this.activeScript === id) this.activeScript = this.openScripts[this.openScripts.length - 1] ?? null;
    this.bump();
  }
}

export const editor = new Editor();

/** Re-renders when the chosen value changes. Pick something comparable by identity or a primitive. */
export function useEditor<T>(pickValue: (e: Editor) => T): T {
  const get = useCallback(() => pickValue(editor), [pickValue]);
  return useSyncExternalStore(editor.subscribe, get, get);
}
/** Re-renders on every change. */
export function useEditorVersion(): number { return useSyncExternalStore(editor.subscribe, editor.getVersion, editor.getVersion); }
