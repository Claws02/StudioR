import type { Tree } from '../tree';
import type { Vec2, Vec3 } from '../values/types';
import { isA } from '../reflection';
import { browserMeasure, css, fontCss, fontOf, layoutGui, plainText, reader, wrapLines } from './layout';

export type ImageSource = (uri: string) => CanvasImageSource | null;

/** Draws a GUI onto a canvas. Used for signs in the 3D world, where the page's own elements cannot go. */
export function paintGui(g: CanvasRenderingContext2D, tree: Tree, root: string, w: number, h: number, image: ImageSource) {
  const boxes = layoutGui(tree, root, w, h, browserMeasure);
  const p = reader(tree);
  const child = (id: string, cls: string) => tree.children(id).find((c) => c.cls === cls);
  g.clearRect(0, 0, w, h);
  const clips = new Map<string, string[]>();
  const by = new Map(boxes.map((b) => [b.id, b]));
  for (const b of boxes) {
    const up = b.parent ? (clips.get(b.parent) ?? []) : [];
    clips.set(b.id, b.clip ? [...up, b.id] : up);
    g.save();
    for (const c of up) { const k = by.get(c)!; g.beginPath(); g.rect(k.x, k.y, k.w, k.h); g.clip(); }
    if (b.rot) { g.translate(b.x + b.w / 2, b.y + b.h / 2); g.rotate((b.rot * Math.PI) / 180); g.translate(-b.x - b.w / 2, -b.y - b.h / 2); }
    const corner = child(b.id, 'UICorner'), cr = corner ? p<Vec2>(corner.id, 'CornerRadius', [0, 8]) : [0, 0];
    const r = Math.min(cr[0]! * Math.min(b.w, b.h) + cr[1]!, Math.min(b.w, b.h) / 2);
    const back = 1 - p(b.id, 'BackgroundTransparency', 0);
    g.beginPath();
    g.roundRect(b.x, b.y, b.w, b.h, r);
    if (back > 0) {
      const grad = child(b.id, 'UIGradient');
      g.fillStyle = css(p<Vec3>(b.id, 'BackgroundColor3', [1, 1, 1]), 1, back);
      if (grad) {
        const a = (p(grad.id, 'Rotation', 0) * Math.PI) / 180, x = Math.cos(a) * b.w / 2, y = Math.sin(a) * b.h / 2, l = g.createLinearGradient(b.x + b.w / 2 - x, b.y + b.h / 2 - y, b.x + b.w / 2 + x, b.y + b.h / 2 + y);
        const base = p<Vec3>(b.id, 'BackgroundColor3', [1, 1, 1]);
        for (const [t, cr2, cg, cb] of p<number[][]>(grad.id, 'Color', [[0, 1, 1, 1]])) l.addColorStop(t!, css([cr2! * base[0], cg! * base[1], cb! * base[2]], 1, back));
        g.fillStyle = l;
      }
      g.fill();
    }
    const border = p(b.id, 'BorderSizePixel', 1);
    const stroke = tree.children(b.id).find((c) => c.cls === 'UIStroke');
    const words = isA(b.node.cls, 'TextLabel') || isA(b.node.cls, 'TextButton') || isA(b.node.cls, 'TextBox');
    if (stroke && (!words || p(stroke.id, 'ApplyStrokeMode', 0) === 1)) { g.lineWidth = p(stroke.id, 'Thickness', 1); g.strokeStyle = css(p<Vec3>(stroke.id, 'Color', [0, 0, 0]), 1, 1 - p(stroke.id, 'Transparency', 0)); g.stroke(); }
    else if (border > 0 && back > 0 && !corner) { g.lineWidth = border; g.strokeStyle = css(p<Vec3>(b.id, 'BorderColor3', [0.1, 0.16, 0.2]), 1, back); g.stroke(); }
    if (isA(b.node.cls, 'ImageLabel') || isA(b.node.cls, 'ImageButton')) {
      const c = tree.prop(b.id, 'Image') ?? tree.prop(b.id, 'ImageContent'), uri = typeof c?.v === 'string' ? c.v : c?.t === 'Content' && c.v && 'uri' in c.v ? c.v.uri : '';
      const im = uri ? image(uri) : null;
      g.globalAlpha = 1 - p(b.id, 'ImageTransparency', 0);
      if (im) { g.clip(); g.drawImage(im, b.x, b.y, b.w, b.h); }
    }
    if (words) {
      const f = fontOf(tree, b.id), size = b.textSize;
      g.font = fontCss(f, size);
      const wrap = p(b.id, 'TextWrapped', false) || p(b.id, 'TextScaled', false);
      const raw = p(b.id, 'Text', ''), lines = wrapLines(g, p(b.id, 'RichText', false) ? plainText(raw) : raw, wrap ? b.w : null);
      const xa = p(b.id, 'TextXAlignment', 2), ya = p(b.id, 'TextYAlignment', 1), lh = size * 1.15;
      g.textAlign = xa === 0 ? 'left' : xa === 1 ? 'right' : 'center';
      g.textBaseline = 'middle';
      const x = xa === 0 ? b.x : xa === 1 ? b.x + b.w : b.x + b.w / 2, y0 = ya === 0 ? b.y : ya === 2 ? b.y + b.h - lines.length * lh : b.y + (b.h - lines.length * lh) / 2;
      const solid = 1 - p(b.id, 'TextTransparency', 0), so = 1 - p(b.id, 'TextStrokeTransparency', 1);
      lines.forEach((t, i) => {
        const y = y0 + (i + 0.5) * lh;
        if (stroke && p(stroke.id, 'ApplyStrokeMode', 0) === 0) { g.lineJoin = 'round'; g.lineWidth = p(stroke.id, 'Thickness', 1) * 2; g.strokeStyle = css(p<Vec3>(stroke.id, 'Color', [0, 0, 0]), 1, 1 - p(stroke.id, 'Transparency', 0)); g.strokeText(t, x, y); }
        else if (so > 0) { g.lineWidth = 2; g.strokeStyle = css(p<Vec3>(b.id, 'TextStrokeColor3', [0, 0, 0]), 1, so); g.strokeText(t, x, y); }
        g.fillStyle = css(p<Vec3>(b.id, 'TextColor3', [0.1, 0.16, 0.2]), 1, solid);
        g.fillText(t, x, y);
      });
    }
    g.restore();
  }
}
