import type { Node } from '../doc';
import { isA } from '../reflection';
import type { Tree } from '../tree';
import type { Vec2, Vec3 } from '../values/types';

export interface Box {
  id: string; node: Node; parent: string | null;
  x: number; y: number; w: number; h: number;
  rot: number; z: number; textSize: number; clip: boolean;
  /** Scrolled content size for a ScrollingFrame. */
  canvas?: Vec2;
}
export interface Measure { (text: string, font: FontSpec, size: number, wrapWidth: number | null): Vec2 }
export interface FontSpec { family: string; weight: number; italic: boolean }

type Widen<T> = T extends number ? number : T extends boolean ? boolean : T extends string ? string : T;
/** Reads a property's value, with a fallback for classes that lack it. */
export const reader = (tree: Tree) => <T>(id: string, name: string, d: T): Widen<T> => (tree.prop(id, name)?.v as Widen<T> | undefined) ?? (d as Widen<T>);

type U2 = [number, number, number, number];
const FAMILIES: [RegExp, string][] = [
  [/RobotoMono|Inconsolata|code/i, '"IBM Plex Mono", ui-monospace, monospace'], [/Merriweather|Bodoni|Garamond|Antique|Arimo|Guru|Fantasy|Grenze/i, 'Georgia, "Times New Roman", serif'],
  [/Luckiest|Bangers|FredokaOne|Cartoon|Arcade|Creepster|Special/i, '"Arial Rounded MT Bold", "Chalkboard SE", system-ui, sans-serif'],
];
/** Roblox's fonts are not bundled, so text uses the closest face the device has. */
export function fontOf(tree: Tree, id: string): FontSpec {
  const f = tree.prop(id, 'FontFace');
  const v = f?.t === 'Font' ? f.v : null;
  return { family: FAMILIES.find(([r]) => r.test(v?.family ?? ''))?.[1] ?? '"IBM Plex Sans", system-ui, sans-serif', weight: v?.weight ?? 400, italic: v?.style === 'Italic' };
}
export const plainText = (s: string) => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Places every visible GUI object under a layer collector, following Roblox's UDim2, layout and constraint rules. */
export function layoutGui(tree: Tree, root: string, w: number, h: number, measure: Measure, scroll: ReadonlyMap<string, Vec2> = new Map()): Box[] {
  const out: Box[] = [];
  const p = reader(tree);
  const kid = (n: Node, cls: string) => { for (const c of n.children) { const x = tree.get(c); if (x?.cls === cls) return x; } return null; };
  const text = (n: Node) => (isA(n.cls, 'TextLabel') || isA(n.cls, 'TextButton') || isA(n.cls, 'TextBox') ? (p(n.id, 'RichText', false) ? plainText(p(n.id, 'Text', '')) : p(n.id, 'Text', '')) : null);

  function size(n: Node, pw: number, ph: number, scale: number, cell?: Vec2): Vec2 {
    const s = p<U2>(n.id, 'Size', [0, 100, 0, 100]);
    const c = p(n.id, 'SizeConstraint', 0);
    const bx = c === 2 ? ph : pw, by = c === 1 ? pw : ph;
    let a = cell ? cell[0] : bx * s[0] + s[1] * scale, b = cell ? cell[1] : by * s[2] + s[3] * scale;
    const auto = p(n.id, 'AutomaticSize', 0);
    if (auto && !cell) {
      let need: Vec2 = [0, 0];
      const t = text(n), pad = padding(n, a, b);
      if (t !== null) { const m = measure(t, fontOf(tree, n.id), p(n.id, 'TextSize', 14) * scale, auto === 2 ? Math.max(a - pad[0] - pad[1], 1) : null); need = [m[0], m[1]]; }
      const inner = content(n, Math.max(a - pad[0] - pad[1], 0), Math.max(b - pad[2] - pad[3], 0), scale);
      need = [Math.max(need[0], inner[0]) + pad[0] + pad[1], Math.max(need[1], inner[1]) + pad[2] + pad[3]];
      if (auto & 1) a = Math.max(a, need[0]);
      if (auto & 2) b = Math.max(b, need[1]);
    }
    const ratio = kid(n, 'UIAspectRatioConstraint');
    if (ratio) {
      const r = p(ratio.id, 'AspectRatio', 1) || 1, fit = p(ratio.id, 'AspectType', 0) === 0, wide = p(ratio.id, 'DominantAxis', 0) === 0;
      if (fit) { if (a / b > r) a = b * r; else b = a / r; } else if (wide) b = a / r; else a = b * r;
    }
    const lim = kid(n, 'UISizeConstraint');
    if (lim) { const lo = p<Vec2>(lim.id, 'MinSize', [0, 0]), hi = p<Vec2>(lim.id, 'MaxSize', [Infinity, Infinity]); a = Math.min(Math.max(a, lo[0]), hi[0]); b = Math.min(Math.max(b, lo[1]), hi[1]); }
    const k = kid(n, 'UIScale');
    if (k) { const v = p(k.id, 'Scale', 1); a *= v; b *= v; }
    return [Math.max(a, 0), Math.max(b, 0)];
  }
  function padding(n: Node, a: number, b: number): [number, number, number, number] {
    const u = kid(n, 'UIPadding');
    if (!u) return [0, 0, 0, 0];
    const d = (k: string, full: number) => { const v = p<Vec2>(u.id, k, [0, 0]); return v[0] * full + v[1]; };
    return [d('PaddingLeft', a), d('PaddingRight', a), d('PaddingTop', b), d('PaddingBottom', b)];
  }
  const guiKids = (n: Node) => n.children.map((c) => tree.get(c)!).filter((c) => c && isA(c.cls, 'GuiObject') && p(c.id, 'Visible', true));
  function ordered(list: Node[], layout: Node) {
    const byName = p(layout.id, 'SortOrder', 2) === 0;
    return list.map((n, i) => ({ n, i })).sort((a, b) => (byName ? (a.n.name < b.n.name ? -1 : a.n.name > b.n.name ? 1 : 0) : p(a.n.id, 'LayoutOrder', 0) - p(b.n.id, 'LayoutOrder', 0)) || a.i - b.i).map((x) => x.n);
  }
  interface Placed { n: Node; x: number; y: number; w: number; h: number }
  function arrange(n: Node, w: number, h: number, scale: number): { list: Placed[]; used: Vec2 } {
    const kids = guiKids(n);
    const line = kid(n, 'UIListLayout'), grid = kid(n, 'UIGridLayout');
    if (line) {
      const across = p(line.id, 'FillDirection', 1) === 0, wrap = p(line.id, 'Wraps', false);
      const g = p<Vec2>(line.id, 'Padding', [0, 0]), gap = g[0] * (across ? w : h) + g[1] * scale;
      const ha = p(line.id, 'HorizontalAlignment', 1), va = p(line.id, 'VerticalAlignment', 1);
      const rows: { items: { n: Node; w: number; h: number }[]; main: number; cross: number }[] = [{ items: [], main: 0, cross: 0 }];
      for (const c of ordered(kids, line)) {
        const [cw, ch] = size(c, w, h, scale), m = across ? cw : ch, x = across ? ch : cw;
        let r = rows[rows.length - 1]!;
        if (wrap && r.items.length && r.main + gap + m > (across ? w : h) + 0.01) { r = { items: [], main: 0, cross: 0 }; rows.push(r); }
        r.main += (r.items.length ? gap : 0) + m;
        r.cross = Math.max(r.cross, x);
        r.items.push({ n: c, w: cw, h: ch });
      }
      const off = (k: number, full: number, got: number) => (k === 0 ? (full - got) / 2 : k === 2 ? full - got : 0);
      const cross = rows.reduce((s, r) => s + r.cross, 0) + gap * (rows.length - 1), list: Placed[] = [];
      let c0 = across ? off(va, h, cross) : off(ha, w, cross);
      for (const r of rows) {
        let at = across ? off(ha, w, r.main) : off(va, h, r.main);
        for (const i of r.items) {
          const spare = r.cross - (across ? i.h : i.w), al = across ? va : ha, d = al === 0 ? spare / 2 : al === 2 ? spare : 0;
          list.push(across ? { ...i, x: at, y: c0 + d } : { ...i, x: c0 + d, y: at });
          at += (across ? i.w : i.h) + gap;
        }
        c0 += r.cross + gap;
      }
      const main = Math.max(0, ...rows.map((r) => r.main));
      return { list, used: across ? [main, cross] : [cross, main] };
    }
    if (grid) {
      const cs = p<U2>(grid.id, 'CellSize', [0, 100, 0, 100]), cp = p<U2>(grid.id, 'CellPadding', [0, 5, 0, 5]);
      const cw = cs[0] * w + cs[1] * scale, ch = cs[2] * h + cs[3] * scale, px = cp[0] * w + cp[1] * scale, py = cp[2] * h + cp[3] * scale;
      const across = p(grid.id, 'FillDirection', 0) === 0, max = p(grid.id, 'FillDirectionMaxCells', 0);
      const fit = Math.max(1, Math.floor(((across ? w + px : h + py) + 0.01) / Math.max(across ? cw + px : ch + py, 1)));
      const per = max > 0 ? Math.min(max, fit) : fit;
      const items = ordered(kids, grid), rows = Math.ceil(items.length / per), n1 = Math.min(items.length, per);
      const used: Vec2 = across ? [n1 * (cw + px) - px, rows * (ch + py) - py] : [rows * (cw + px) - px, n1 * (ch + py) - py];
      const ha = p(grid.id, 'HorizontalAlignment', 1), va = p(grid.id, 'VerticalAlignment', 1);
      const ox = ha === 0 ? (w - used[0]) / 2 : ha === 2 ? w - used[0] : 0, oy = va === 0 ? (h - used[1]) / 2 : va === 2 ? h - used[1] : 0;
      return { list: items.map((n, i) => { const a = i % per, b = Math.floor(i / per), [sw, sh] = size(n, w, h, scale, [cw, ch]); return { n, x: ox + (across ? a : b) * (cw + px), y: oy + (across ? b : a) * (ch + py), w: sw, h: sh }; }), used: [Math.max(used[0], 0), Math.max(used[1], 0)] };
    }
    let ux = 0, uy = 0;
    const list = kids.map((c) => {
      const [cw, ch] = size(c, w, h, scale), at = p<U2>(c.id, 'Position', [0, 0, 0, 0]), an = p<Vec2>(c.id, 'AnchorPoint', [0, 0]);
      const x = at[0] * w + at[1] * scale - an[0] * cw, y = at[2] * h + at[3] * scale - an[1] * ch;
      ux = Math.max(ux, x + cw); uy = Math.max(uy, y + ch);
      return { n: c, x, y, w: cw, h: ch };
    });
    return { list, used: [ux, uy] };
  }
  const content = (n: Node, w: number, h: number, scale: number) => arrange(n, w, h, scale).used;

  function put(n: Node, x: number, y: number, w: number, h: number, scale: number, z: number, parent: string | null, global: boolean) {
    const pad = padding(n, w, h), scroller = n.cls === 'ScrollingFrame';
    let iw = w - pad[0] - pad[1], ih = h - pad[2] - pad[3], canvas: Vec2 | undefined;
    const k = kid(n, 'UIScale');
    const s = k ? scale * p(k.id, 'Scale', 1) : scale;
    if (scroller) {
      const cs = p<U2>(n.id, 'CanvasSize', [0, 0, 2, 0]), auto = p(n.id, 'AutomaticCanvasSize', 0);
      let cw = Math.max(cs[0] * w + cs[1], 0), ch = Math.max(cs[2] * h + cs[3], 0);
      if (auto) { const u = content(n, iw, ih, s); if (auto & 1) cw = Math.max(cw, u[0] + pad[0] + pad[1]); if (auto & 2) ch = Math.max(ch, u[1] + pad[2] + pad[3]); }
      canvas = [Math.max(cw, w), Math.max(ch, h)];
      iw = canvas[0] - pad[0] - pad[1]; ih = canvas[1] - pad[2] - pad[3];
    }
    if (parent !== null || isA(n.cls, 'GuiObject')) out.push({ id: n.id, node: n, parent, x, y, w, h, rot: p(n.id, 'Rotation', 0), z, textSize: textSize(n, w - pad[0] - pad[1], h - pad[2] - pad[3], s), clip: scroller || p(n.id, 'ClipsDescendants', false), ...(canvas ? { canvas } : {}) });
    const at = scroll.get(n.id) ?? p<Vec2>(n.id, 'CanvasPosition', [0, 0]);
    const placed = arrange(n, iw, ih, s).list;
    placed.map((c, i) => ({ c, i, z: p(c.n.id, 'ZIndex', 1) })).sort((a, b) => a.z - b.z || a.i - b.i).forEach(({ c, z: cz }) => {
      put(c.n, x + pad[0] + c.x - (scroller ? at[0] : 0), y + pad[2] + c.y - (scroller ? at[1] : 0), c.w, c.h, s, global ? cz : z, n.id, global);
    });
  }
  function textSize(n: Node, w: number, h: number, scale: number): number {
    const t = text(n);
    if (t === null) return 0;
    let size = p(n.id, 'TextSize', 14) * scale;
    if (p(n.id, 'TextScaled', false)) {
      const f = fontOf(tree, n.id), lim = kid(n, 'UITextSizeConstraint');
      const hi = lim ? p(lim.id, 'MaxTextSize', 100) : 100, lo = lim ? p(lim.id, 'MinTextSize', 1) : 1;
      let a = lo, b = hi;
      while (b - a > 0.5) { const m = (a + b) / 2, [mw, mh] = measure(t || 'A', f, m, w); if (mw <= w + 0.5 && mh <= h) a = m; else b = m; }
      size = Math.floor(a);
    }
    return size;
  }
  const r = tree.get(root);
  if (r) {
    const global = p(root, 'ZIndexBehavior', 1) === 0;
    put(r, 0, 0, w, h, 1, 0, null, global);
    if (global) { const order = new Map(out.map((b, i) => [b, i])); out.sort((a, b) => a.z - b.z || order.get(a)! - order.get(b)!); }
  }
  return out;
}

export const css = (c: Vec3 | undefined, k = 1, a = 1) => { const v = c ?? [1, 1, 1]; return `rgba(${v.map((x) => Math.round((x / k) * 255)).join(',')},${a})`; };

let ctx: CanvasRenderingContext2D | null = null;
export const fontCss = (f: FontSpec, size: number) => `${f.italic ? 'italic ' : ''}${f.weight} ${size}px ${f.family}`;
export function wrapLines(g: CanvasRenderingContext2D, text: string, width: number | null): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (width === null) { out.push(line); continue; }
    let cur = '';
    for (const word of line.split(' ')) { const next = cur ? cur + ' ' + word : word; if (cur && g.measureText(next).width > width) { out.push(cur); cur = word; } else cur = next; }
    out.push(cur);
  }
  return out;
}
/** Measures with the browser's own text engine. */
export const browserMeasure: Measure = (text, f, size, wrap) => {
  ctx ??= document.createElement('canvas').getContext('2d')!;
  ctx.font = fontCss(f, size);
  const lines = wrapLines(ctx, text, wrap);
  return [Math.max(0, ...lines.map((l) => ctx!.measureText(l).width)), lines.length * size * 1.15];
};
