import { isA } from '../reflection';
import type { Tree } from '../tree';
import type { Vec2, Vec3 } from '../values/types';
import { type Box, browserMeasure, css, fontOf, layoutGui, reader } from './layout';

export interface GuiEvents {
  /** k: Activated, MouseEnter, MouseLeave, MouseButton1Down, MouseButton1Up, text, FocusLost */
  fire(id: string, k: string, extra?: Record<string, unknown>): void;
}

/** The rich text tags Roblox documents, rebuilt as elements. Anything else shows as text, so nothing in a game can add markup to the page. */
function rich(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  const stack: { tag: string; el: Node }[] = [{ tag: '', el: out }];
  const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  for (const part of text.split(/(<[^>]+>)/)) {
    const top = stack[stack.length - 1]!.el, m = /^<(\/?)(\w+)([^>]*)>$/.exec(part);
    if (!m) { if (part) top.appendChild(document.createTextNode(decode(part))); continue; }
    const tag = m[2]!.toLowerCase();
    if (tag === 'br') { top.appendChild(document.createElement('br')); continue; }
    if (m[1]) { const i = stack.map((s) => s.tag).lastIndexOf(tag); if (i > 0) stack.length = i; continue; }
    const el = document.createElement('span'), at = (k: string) => new RegExp(`${k}\\s*=\\s*["']([^"']*)["']`).exec(m[3]!)?.[1];
    if (tag === 'b') el.style.fontWeight = '700'; else if (tag === 'i') el.style.fontStyle = 'italic'; else if (tag === 'u') el.style.textDecoration = 'underline'; else if (tag === 's') el.style.textDecoration = 'line-through';
    else if (tag === 'font') {
      const c = at('color'), s = at('size'), t = at('transparency');
      if (c && /^(#[0-9a-f]{3,8}|rgb\([\d, ]+\))$/i.test(c)) el.style.color = c;
      if (s && Number(s)) el.style.fontSize = Number(s) + 'px';
      if (t && Number(t)) el.style.opacity = String(1 - Number(t));
    }
    top.appendChild(el);
    stack.push({ tag, el });
  }
  return out;
}

/** Shows ScreenGuis as page elements: positions come from the shared layout code, so they match what scripts read. */
export class GuiDom {
  readonly root = document.createElement('div');
  private els = new Map<string, { el: HTMLElement; words: HTMLElement | null; key: string }>();
  private scroll = new Map<string, Vec2>();
  private boxes = new Map<string, Box>();
  /** Set while the layout is being edited: taps select instead of clicking. */
  editing = false;

  constructor(private tree: Tree, private events: GuiEvents, private image: (uri: string) => string | null) {
    Object.assign(this.root.style, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none' });
  }
  rect(id: string): [number, number, number, number] { const b = this.boxes.get(id); return b ? [b.x, b.y, b.w, b.h] : [0, 0, 0, 0]; }
  hit(x: number, y: number): Box | null {
    let best: Box | null = null;
    for (const b of this.boxes.values()) if (x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) best = b;
    return best;
  }

  /** Lays out every ScreenGui under a container (StarterGui while editing, PlayerGui while playing). */
  update(container: string | null, w: number, h: number) {
    this.boxes.clear();
    const live = new Set<string>();
    const p = reader(this.tree);
    const screens = container ? this.tree.children(container).filter((c) => c.cls === 'ScreenGui' && p(c.id, 'Enabled', true)) : [];
    screens.map((s, i) => ({ s, i, o: p(s.id, 'DisplayOrder', 0) })).sort((a, b) => a.o - b.o || a.i - b.i).forEach(({ s }, layer) => {
      const list = layoutGui(this.tree, s.id, w, h, browserMeasure, this.scroll);
      const holder = this.holder('screen:' + s.id, this.root, live);
      holder.style.zIndex = String(layer);
      list.forEach((b, i) => { this.boxes.set(b.id, b); this.draw(b, i, holder, list, live); });
    });
    for (const [id, e] of this.els) if (!live.has(id)) { e.el.remove(); this.els.delete(id); }
  }
  private holder(id: string, parent: HTMLElement, live: Set<string>) {
    live.add(id);
    let e = this.els.get(id);
    if (!e) { const el = document.createElement('div'); Object.assign(el.style, { position: 'absolute', inset: '0', pointerEvents: 'none' }); parent.appendChild(el); e = { el, words: null, key: '' }; this.els.set(id, e); }
    return e.el;
  }

  private draw(b: Box, order: number, holder: HTMLElement, list: Box[], live: Set<string>) {
    const { tree } = this, p = reader(tree), n = b.node, id = b.id;
    live.add(id);
    const isText = isA(n.cls, 'TextLabel') || isA(n.cls, 'TextButton'), isBox = n.cls === 'TextBox', isImage = isA(n.cls, 'ImageLabel') || isA(n.cls, 'ImageButton');
    const isButton = isA(n.cls, 'GuiButton');
    let e = this.els.get(id);
    if (!e) {
      const el = document.createElement(isButton ? 'button' : 'div');
      el.dataset.gui = id;
      let words: HTMLElement | null = null;
      if (isBox) { words = document.createElement('input'); this.wireBox(id, words as HTMLInputElement); } else if (isText) words = document.createElement('span');
      if (words) el.appendChild(words);
      if (isButton) this.wireButton(id, el);
      if (n.cls === 'ScrollingFrame') this.wireScroll(id, el);
      if (isA(n.cls, 'GuiObject')) { el.addEventListener('pointerenter', () => this.events.fire(id, 'MouseEnter')); el.addEventListener('pointerleave', () => this.events.fire(id, 'MouseLeave')); }
      e = { el, words, key: '' };
      this.els.set(id, e);
    }
    const { el, words } = e;
    if (el.parentElement !== holder) holder.appendChild(el);
    // Clip against every clipping ancestor.
    let cx0 = -1e5, cy0 = -1e5, cx1 = 1e5, cy1 = 1e5;
    for (let q = b.parent; q; q = this.boxes.get(q)?.parent ?? null) { const k = this.boxes.get(q); if (k?.clip) { cx0 = Math.max(cx0, k.x - b.x); cy0 = Math.max(cy0, k.y - b.y); cx1 = Math.min(cx1, k.x + k.w - b.x); cy1 = Math.min(cy1, k.y + k.h - b.y); } }
    void list;
    const kids = tree.children(id), one = (c: string) => kids.find((k) => k.cls === c);
    const corner = one('UICorner'), stroke = one('UIStroke'), grad = one('UIGradient');
    const cr = corner ? p<Vec2>(corner.id, 'CornerRadius', [0, 8]) : null, radius = cr ? Math.min(cr[0] * Math.min(b.w, b.h) + cr[1], Math.min(b.w, b.h) / 2) : 0;
    const alpha = 1 - p(id, 'BackgroundTransparency', 0), back = p<Vec3>(id, 'BackgroundColor3', [1, 1, 1]);
    const border = p(id, 'BorderSizePixel', 1);
    const contextual = stroke && p(stroke.id, 'ApplyStrokeMode', 0) === 0 && (isText || isBox);
    const shadow = stroke && !contextual ? `0 0 0 ${p(stroke.id, 'Thickness', 1)}px ${css(p<Vec3>(stroke.id, 'Color', [0, 0, 0]), 1, 1 - p(stroke.id, 'Transparency', 0))}` : border > 0 && alpha > 0 && !corner ? `0 0 0 ${border}px ${css(p<Vec3>(id, 'BorderColor3', [0.1, 0.16, 0.2]), 1, alpha)}` : 'none';
    let bg = css(back, 1, alpha), bgImage = 'none';
    if (grad && alpha > 0) {
      const stops = p<number[][]>(grad.id, 'Color', [[0, 1, 1, 1]]).map(([t, r, g, bl]) => `${css([r! * back[0], g! * back[1], bl! * back[2]], 1, alpha)} ${t! * 100}%`);
      bg = 'transparent';
      bgImage = `linear-gradient(${90 + p(grad.id, 'Rotation', 0)}deg, ${stops.join(',')})`;
    }
    if (isImage) {
      const c = tree.prop(id, 'Image') ?? tree.prop(id, 'ImageContent'), uri = typeof c?.v === 'string' ? c.v : c?.t === 'Content' && c.v && 'uri' in c.v ? c.v.uri : '';
      const src = uri ? this.image(uri) : null;
      if (src) bgImage = `url("${src}")`; else if (uri) bgImage = 'repeating-linear-gradient(45deg,#0003 0 6px,#fff3 6px 12px)';
    }
    const clipped = cx0 > 0 || cy0 > 0 || cx1 < b.w || cy1 < b.h;
    const active = !this.editing && (isButton || isBox || n.cls === 'ScrollingFrame' || p(id, 'Active', false));
    const style = `position:absolute;left:${b.x.toFixed(2)}px;top:${b.y.toFixed(2)}px;width:${b.w.toFixed(2)}px;height:${b.h.toFixed(2)}px;z-index:${order};margin:0;padding:0;border:0;border-radius:${radius}px;`
      + `background-color:${bg};background-image:${bgImage};background-size:100% 100%;box-shadow:${shadow};transform:${b.rot ? `rotate(${b.rot}deg)` : 'none'};pointer-events:${active ? 'auto' : 'none'};`
      + `clip-path:${clipped ? `inset(${Math.max(0, cy0)}px ${Math.max(0, b.w - cx1)}px ${Math.max(0, b.h - cy1)}px ${Math.max(0, cx0)}px)` : 'none'};overflow:visible;touch-action:manipulation;`
      + `opacity:${isImage ? 1 - p(id, 'ImageTransparency', 0) : 1}`;
    if (e.key !== style) { el.style.cssText = style; e.key = style; }
    if (words) {
      const f = fontOf(tree, id), xa = p(id, 'TextXAlignment', 2), ya = p(id, 'TextYAlignment', 1), wrap = p(id, 'TextWrapped', false) || p(id, 'TextScaled', false);
      const so = 1 - p(id, 'TextStrokeTransparency', 1), sc = css(p<Vec3>(id, 'TextStrokeColor3', [0, 0, 0]), 1, so);
      const outline = contextual ? `-webkit-text-stroke:${p(stroke.id, 'Thickness', 1) * 2}px ${css(p<Vec3>(stroke.id, 'Color', [0, 0, 0]))};paint-order:stroke fill;` : so > 0 ? `text-shadow:1px 0 ${sc},-1px 0 ${sc},0 1px ${sc},0 -1px ${sc};` : '';
      const pad = one('UIPadding'), side = (k: string, full: number) => { if (!pad) return 0; const v = p<Vec2>(pad.id, k, [0, 0]); return v[0] * full + v[1]; };
      words.style.cssText = `position:absolute;inset:${side('PaddingTop', b.h)}px ${side('PaddingRight', b.w)}px ${side('PaddingBottom', b.h)}px ${side('PaddingLeft', b.w)}px;display:flex;justify-content:${xa === 0 ? 'flex-start' : xa === 1 ? 'flex-end' : 'center'};align-items:${ya === 0 ? 'flex-start' : ya === 2 ? 'flex-end' : 'center'};`
        + `text-align:${xa === 0 ? 'left' : xa === 1 ? 'right' : 'center'};font:${f.italic ? 'italic ' : ''}${f.weight} ${b.textSize}px/1.15 ${f.family};color:${css(p<Vec3>(id, 'TextColor3', [0.1, 0.16, 0.2]), 1, 1 - p(id, 'TextTransparency', 0))};white-space:${wrap ? 'pre-wrap' : 'pre'};overflow-wrap:break-word;${outline}`
        + (isBox ? 'width:100%;height:100%;background:none;border:0;outline:0;padding:0 4px;' : '');
      const text = p(id, 'Text', '');
      if (isBox) {
        const i = words as HTMLInputElement;
        if (document.activeElement !== i && i.value !== text) i.value = text;
        i.placeholder = p(id, 'PlaceholderText', '');
      } else {
        const isRich = p(id, 'RichText', false);
        if (words.dataset.t !== text + isRich) { words.dataset.t = text + isRich; const inner = document.createElement('span'); if (isRich) inner.appendChild(rich(text)); else inner.textContent = text; words.replaceChildren(inner); }
      }
    }
  }
  private wireButton(id: string, el: HTMLElement) {
    el.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.events.fire(id, 'MouseButton1Down', { x: ev.clientX, y: ev.clientY }); });
    el.addEventListener('pointerup', (ev) => { ev.stopPropagation(); this.events.fire(id, 'MouseButton1Up', { x: ev.clientX, y: ev.clientY }); });
    el.addEventListener('click', (ev) => { ev.stopPropagation(); this.events.fire(id, 'Activated'); });
  }
  private wireBox(id: string, el: HTMLInputElement) {
    el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    el.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') { this.events.fire(id, 'FocusLost', { v: true }); el.dataset.done = '1'; el.blur(); } });
    el.addEventListener('input', () => this.events.fire(id, 'text', { v: el.value }));
    el.addEventListener('blur', () => { if (!el.dataset.done) this.events.fire(id, 'FocusLost', { v: false }); delete el.dataset.done; });
  }
  private wireScroll(id: string, el: HTMLElement) {
    const by = (dx: number, dy: number) => {
      const b = this.boxes.get(id), at = this.scroll.get(id) ?? [0, 0];
      if (b?.canvas) this.scroll.set(id, [Math.max(0, Math.min(b.canvas[0] - b.w, at[0] + dx)), Math.max(0, Math.min(b.canvas[1] - b.h, at[1] + dy))]);
      this.dirty = true;
    };
    el.addEventListener('wheel', (e) => { e.preventDefault(); by(e.deltaX, e.deltaY); }, { passive: false });
    let last: [number, number] | null = null;
    el.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (last) { by(last[0] - e.clientX, last[1] - e.clientY); last = [e.clientX, e.clientY]; } });
    el.addEventListener('pointerup', () => { last = null; });
  }
  dirty = false;
  dispose() { this.root.remove(); this.els.clear(); }
}
