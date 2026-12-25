import type { SceneDoc } from '../doc';
import { isA } from '../reflection';
import { type Props, pv, type Vec2, type Vec3 } from '../values/types';
import { type Box, layoutGui, type Measure } from './layout';

/** Moving, resizing and making interface elements. No page code here, so the tests can use it directly. */
export type Unit = 'scale' | 'offset';
type U4 = [number, number, number, number];
const get = <T>(doc: SceneDoc, id: string, k: string, d: T): T => (doc.prop(id, k)?.v as T | undefined) ?? d;
const round = (x: number, k: number) => Math.round(x * k) / k;
/** Layout objects place their siblings themselves, so Position does nothing for those. */
export const placedByLayout = (doc: SceneDoc, id: string) => { const p = doc.get(id)?.parent; return !!p && doc.children(p).some((c) => ['UIListLayout', 'UIGridLayout', 'UITableLayout', 'UIPageLayout'].includes(c.cls)); };

/** Applies a drag in screen pixels. dx/dy move the element; l/t/r/b move one edge. */
export function dragGui(doc: SceneDoc, id: string, parent: Vec2, d: { dx?: number; dy?: number; l?: number; t?: number; r?: number; b?: number }, unit: Unit) {
  const pos = [...get<U4>(doc, id, 'Position', [0, 0, 0, 0])] as U4, size = [...get<U4>(doc, id, 'Size', [0, 100, 0, 100])] as U4, anchor = get<Vec2>(doc, id, 'AnchorPoint', [0, 0]);
  const add = (v: U4, axis: 0 | 1, px: number) => { if (!px) return; const i = axis * 2; if (unit === 'scale') v[i] = round(v[i]! + px / Math.max(1, parent[axis]), 10000); else v[i + 1] = Math.round(v[i + 1]! + px); };
  add(pos, 0, d.dx ?? 0); add(pos, 1, d.dy ?? 0);
  ([[0, d.l ?? 0, d.r ?? 0], [1, d.t ?? 0, d.b ?? 0]] as const).forEach(([axis, lo, hi]) => {
    const a = anchor[axis];
    add(size, axis, hi - lo);
    // The edge that was not touched stays where it is, whatever the anchor point.
    add(pos, axis, lo * (1 - a) + hi * a);
  });
  for (const i of [0, 1]) if (size[i * 2]! * parent[i]! + size[i * 2 + 1]! < 4) return;
  doc.setProps(id, { ...(placedByLayout(doc, id) ? {} : { Position: pv('UDim2', pos) }), Size: pv('UDim2', size) });
}
/** Rewrites Position and Size in the other unit without moving anything at this screen size. */
export function convertGui(doc: SceneDoc, id: string, parent: Vec2, unit: Unit) {
  for (const k of ['Position', 'Size'] as const) {
    const v = get<U4>(doc, id, k, k === 'Size' ? [0, 100, 0, 100] : [0, 0, 0, 0]), px = [v[0] * parent[0] + v[1], v[2] * parent[1] + v[3]] as const;
    doc.setProp(id, k, pv('UDim2', unit === 'scale' ? [round(px[0] / Math.max(1, parent[0]), 10000), 0, round(px[1] / Math.max(1, parent[1]), 10000), 0] : [0, Math.round(px[0]), 0, Math.round(px[1])]));
  }
}
export function alignGui(doc: SceneDoc, id: string, x: 0 | 0.5 | 1 | null, y: 0 | 0.5 | 1 | null) {
  const pos = [...get<U4>(doc, id, 'Position', [0, 0, 0, 0])] as U4, anchor = [...get<Vec2>(doc, id, 'AnchorPoint', [0, 0])] as Vec2, edge = (a: number) => (a === 0 ? 16 : a === 1 ? -16 : 0);
  if (x !== null) { pos[0] = x; pos[1] = edge(x); anchor[0] = x; }
  if (y !== null) { pos[2] = y; pos[3] = edge(y); anchor[1] = y; }
  doc.setProps(id, { Position: pv('UDim2', pos), AnchorPoint: pv('Vector2', anchor) });
}
/** Edges and centres near a moving box: parent and siblings. Returns the correction and the lines to draw. */
export function snapGui(box: { x: number; y: number; w: number; h: number }, others: { x: number; y: number; w: number; h: number }[], reach: number): { dx: number; dy: number; lines: ['x' | 'y', number][] } {
  const lines: ['x' | 'y', number][] = [];
  const axis = (at: number, len: number, list: [number, number][], k: 'x' | 'y') => { let best = reach + 1, move = 0, line = 0; for (const [o, l] of list) for (const t of [o, o + l / 2, o + l]) for (const m of [at, at + len / 2, at + len]) if (Math.abs(t - m) < Math.abs(best)) { best = t - m; move = best; line = t; } if (Math.abs(best) <= reach) { lines.push([k, line]); return move; } return 0; };
  const dx = axis(box.x, box.w, others.map((o) => [o.x, o.w]), 'x'), dy = axis(box.y, box.h, others.map((o) => [o.y, o.h]), 'y');
  return { dx, dy, lines };
}

const DARK: Vec3 = [0.11, 0.14, 0.17], LIGHT: Vec3 = [0.96, 0.97, 0.98], BLUE: Vec3 = [0.16, 0.48, 0.81];
const u2 = (a: number, b: number, c: number, d: number) => pv('UDim2', [a, b, c, d]), font = pv('Font', { family: 'rbxasset://fonts/families/GothamSSm.json', weight: 600, style: 'Normal', cached: '' });
const text = (t: string, color: Vec3 = LIGHT): Props => ({ Text: pv('string', t), TextColor3: pv('Color3', color), TextScaled: pv('bool', true), FontFace: font });
const plain = { BackgroundTransparency: pv('float', 1), BorderSizePixel: pv('int', 0) } satisfies Props;
export type Piece = 'Frame' | 'TextLabel' | 'TextButton' | 'TextBox' | 'ImageLabel' | 'ScrollingFrame' | 'Menu' | 'Health bar' | 'Dialog' | 'Inventory' | 'Counter';
export const PIECES: Piece[] = ['Frame', 'TextLabel', 'TextButton', 'TextBox', 'ImageLabel', 'ScrollingFrame', 'Menu', 'Health bar', 'Dialog', 'Inventory', 'Counter'];
/** Adds an element, or a small ready-made group, inside a parent. Sizes use Scale with text limits, so they fit phones and monitors. */
export function addPiece(doc: SceneDoc, parent: string, kind: Piece): string {
  const make = (cls: string, p: string, name: string, props: Props = {}) => doc.create(cls, p, { name, props });
  const round_ = (id: string, k = 0.12) => make('UICorner', id, 'UICorner', { CornerRadius: pv('UDim', [k, 0]) }), limit = (id: string, max: number) => make('UITextSizeConstraint', id, 'UITextSizeConstraint', { MaxTextSize: pv('int', max), MinTextSize: pv('int', 9) });
  const mid = { Position: u2(0.5, 0, 0.5, 0), AnchorPoint: pv('Vector2', [0.5, 0.5]) } satisfies Props, solid = (c: Vec3, a = 0) => ({ BackgroundColor3: pv('Color3', c), BackgroundTransparency: pv('float', a), BorderSizePixel: pv('int', 0) }) satisfies Props;
  const button = (p: string, name: string, label: string, props: Props) => { const b = make('TextButton', p, name, { ...solid(BLUE), ...text(label), ...props }); round_(b, 0.2); limit(b, 24); return b; };
  switch (kind) {
    case 'Frame': { const id = make('Frame', parent, 'Frame', { ...mid, ...solid(DARK, 0.1), Size: u2(0.3, 0, 0.3, 0) }); round_(id, 0.05); return id; }
    case 'TextLabel': { const id = make('TextLabel', parent, 'TextLabel', { ...mid, ...plain, ...text('Text'), Size: u2(0.3, 0, 0.1, 0) }); limit(id, 36); return id; }
    case 'TextButton': return button(parent, 'TextButton', 'Button', { ...mid, Size: u2(0.2, 0, 0, 52) });
    case 'TextBox': { const id = make('TextBox', parent, 'TextBox', { ...mid, ...solid([0.96, 0.97, 0.98]), ...text('', DARK), PlaceholderText: pv('string', 'Type here'), Size: u2(0.3, 0, 0, 48) }); round_(id); limit(id, 22); return id; }
    case 'ImageLabel': return make('ImageLabel', parent, 'ImageLabel', { ...mid, ...plain, Size: u2(0, 160, 0, 160) });
    case 'ScrollingFrame': { const id = make('ScrollingFrame', parent, 'ScrollingFrame', { ...mid, ...solid(DARK, 0.2), Size: u2(0.35, 0, 0.5, 0), CanvasSize: u2(0, 0, 0, 0), AutomaticCanvasSize: pv('token', 2), ScrollBarThickness: pv('int', 8) }); make('UIListLayout', id, 'UIListLayout', { Padding: pv('UDim', [0, 6]), SortOrder: pv('token', 2) }); return id; }
    case 'Menu': {
      const id = make('Frame', parent, 'Menu', { ...mid, ...solid(DARK, 0.1), Size: u2(0.42, 0, 0.72, 0) }); round_(id, 0.04); make('UISizeConstraint', id, 'UISizeConstraint', { MaxSize: pv('Vector2', [460, 560]) });
      const t = make('TextLabel', id, 'Title', { ...plain, ...text('Game title'), Size: u2(0.84, 0, 0.2, 0), Position: u2(0.08, 0, 0.06, 0) }); limit(t, 48);
      ['Play', 'Shop', 'Settings'].forEach((n, i) => button(id, n, n, { Size: u2(0.72, 0, 0.16, 0), Position: u2(0.14, 0, 0.33 + i * 0.205, 0), ...(i ? solid([0.24, 0.29, 0.34]) : {}) }));
      return id;
    }
    case 'Health bar': { const id = make('Frame', parent, 'HealthBar', { ...solid(DARK, 0.2), Size: u2(0.28, 0, 0, 24), Position: u2(0.5, 0, 0, 14), AnchorPoint: pv('Vector2', [0.5, 0]) }); round_(id, 0.5); const f = make('Frame', id, 'Fill', { ...solid([0.36, 0.78, 0.43]), Size: u2(0.7, 0, 1, 0) }); round_(f, 0.5); const t = make('TextLabel', id, 'Amount', { ...plain, ...text('70 / 100'), Size: u2(1, 0, 0.76, 0), Position: u2(0, 0, 0.12, 0) }); limit(t, 15); return id; }
    case 'Dialog': { const id = make('Frame', parent, 'Dialog', { ...solid(DARK, 0.05), Size: u2(0.62, 0, 0.24, 0), Position: u2(0.5, 0, 0.94, 0), AnchorPoint: pv('Vector2', [0.5, 1]) }); round_(id, 0.08); const n = make('TextLabel', id, 'Speaker', { ...plain, ...text('Guide', [1, 0.8, 0.35]), Size: u2(0.6, 0, 0.24, 0), Position: u2(0.04, 0, 0.08, 0), TextXAlignment: pv('token', 0) }); limit(n, 20); const b = make('TextLabel', id, 'Words', { ...plain, ...text('Welcome! The village is past the bridge.'), Size: u2(0.72, 0, 0.5, 0), Position: u2(0.04, 0, 0.38, 0), TextXAlignment: pv('token', 0), TextYAlignment: pv('token', 0), TextWrapped: pv('bool', true) }); limit(b, 22); button(id, 'Next', 'Next', { Size: u2(0.17, 0, 0, 46), Position: u2(0.97, 0, 0.88, 0), AnchorPoint: pv('Vector2', [1, 1]) }); return id; }
    case 'Inventory': {
      const id = make('Frame', parent, 'Inventory', { ...mid, ...solid(DARK, 0.1), Size: u2(0.5, 0, 0.66, 0) }); round_(id, 0.03);
      const t = make('TextLabel', id, 'Title', { ...plain, ...text('Backpack'), Size: u2(0.7, 0, 0, 30), Position: u2(0.04, 0, 0, 12), TextXAlignment: pv('token', 0) }); limit(t, 22);
      const g = make('ScrollingFrame', id, 'Slots', { ...plain, Size: u2(0.92, 0, 1, -60), Position: u2(0.04, 0, 0, 50), CanvasSize: u2(0, 0, 0, 0), AutomaticCanvasSize: pv('token', 2), ScrollBarThickness: pv('int', 6) }); make('UIGridLayout', g, 'UIGridLayout', { CellSize: u2(0, 78, 0, 78), CellPadding: u2(0, 8, 0, 8), SortOrder: pv('token', 2) });
      for (let i = 1; i <= 12; i++) { const s = make('TextButton', g, `Slot${i}`, { ...solid([0.21, 0.26, 0.31]), ...text(''), LayoutOrder: pv('int', i) }); round_(s); }
      return id;
    }
    case 'Counter': { const id = make('TextLabel', parent, 'Counter', { ...solid(DARK, 0.2), ...text('Coins: 0'), Size: u2(0, 170, 0, 40), Position: u2(1, -16, 0, 16), AnchorPoint: pv('Vector2', [1, 0]) }); round_(id, 0.3); limit(id, 20); return id; }
  }
}
/** Things a phone player would trip over: tiny buttons, text cut off, elements off the screen. */
export function reviewGui(doc: SceneDoc, root: string, measure: Measure, screens: [string, number, number][]): string[] {
  const out = new Set<string>();
  for (const [name, w, h] of screens) for (const b of layoutGui(doc, root, w, h, measure)) {
    if (!isA(b.node.cls, 'GuiObject') || doc.prop(b.id, 'Visible')?.v === false || !b.w || !b.h) continue;
    if (isA(b.node.cls, 'GuiButton') && Math.min(b.w, b.h) < 40) out.add(`${b.node.name} is ${Math.round(Math.min(b.w, b.h))} pixels on ${name}. Fingers need about 44.`);
    if (b.parent === root && (b.x < -1 || b.y < -1 || b.x + b.w > w + 1 || b.y + b.h > h + 1)) out.add(`${b.node.name} goes off the edge on ${name}.`);
  }
  return [...out];
}
export const inside = (b: Box, x: number, y: number) => x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h;
