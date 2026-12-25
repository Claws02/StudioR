import { describe, expect, it } from 'vitest';
import { addPiece, alignGui, convertGui, dragGui, PIECES, reviewGui, snapGui } from '@/scene/gui/edit';
import { layoutGui, type Measure } from '@/scene/gui/layout';
import { SceneDoc } from '@/scene/doc';
import { newPlace } from '@/scene/template';
import { pv } from '@/scene/values/types';

const measure: Measure = (t, _f, s) => [t.length * s * 0.5, s];
const setup = () => { const doc = newPlace('t'), sg = doc.service('StarterGui')!.id, screen = doc.create('ScreenGui', sg); return { doc, screen }; };
const box = (doc: SceneDoc, screen: string, id: string, w = 1000, h = 500) => layoutGui(doc, screen, w, h, measure).find((b) => b.id === id)!;

describe('interface editor', () => {
  it('moves by the dragged amount in scale and in pixels, whatever the anchor', () => {
    for (const unit of ['scale', 'offset'] as const) for (const anchor of [[0, 0], [0.5, 0.5], [1, 1]] as const) {
      const { doc, screen } = setup(), id = doc.create('Frame', screen, { props: { Size: pv('UDim2', [0.2, 0, 0.2, 0]), Position: pv('UDim2', [0.5, 0, 0.5, 0]), AnchorPoint: pv('Vector2', [...anchor]) } }), a = box(doc, screen, id);
      dragGui(doc, id, [1000, 500], { dx: 50, dy: -20 }, unit);
      const b = box(doc, screen, id);
      expect([b.x - a.x, b.y - a.y, b.w, b.h].map(Math.round)).toEqual([50, -20, a.w, a.h]);
      // Dragging the right edge leaves the left edge alone.
      dragGui(doc, id, [1000, 500], { r: 30, t: -10 }, unit);
      const c = box(doc, screen, id);
      expect([c.x, c.x + c.w, c.y, c.y + c.h].map(Math.round)).toEqual([b.x, b.x + b.w + 30, b.y - 10, b.y + b.h].map(Math.round));
    }
  });
  it('switches units without moving anything, and only scale follows the screen', () => {
    const { doc, screen } = setup(), id = addPiece(doc, screen, 'Menu'), a = box(doc, screen, id);
    convertGui(doc, id, [1000, 500], 'offset');
    const b = box(doc, screen, id);
    expect(Math.abs(a.x - b.x) + Math.abs(a.w - b.w)).toBeLessThan(2);
    expect(doc.prop(id, 'Size')!.v).toMatchObject({ 0: 0, 2: 0 });
  });
  it('snaps to centres and edges', () => {
    expect(snapGui({ x: 98, y: 40, w: 100, h: 20 }, [{ x: 0, y: 0, w: 300, h: 300 }], 6)).toEqual({ dx: 2, dy: 0, lines: [['x', 150]] });
  });
  it('makes every ready-made piece, in one undo step, and fits phones', () => {
    const { doc, screen } = setup();
    for (const p of PIECES) { const n = doc.undoDepth; doc.transact('add', () => addPiece(doc, screen, p)); expect(doc.undoDepth).toBe(n + 1); }
    expect(doc.children(screen)).toHaveLength(PIECES.length);
    expect(reviewGui(doc, screen, measure, [['iPhone', 844, 390], ['Small phone', 667, 375]])).toEqual([]);
  });
  it('points out buttons too small for a finger and things off the edge', () => {
    const { doc, screen } = setup(), id = addPiece(doc, screen, 'TextButton');
    doc.setProps(id, { Size: pv('UDim2', [0, 20, 0, 20]) });
    alignGui(doc, id, 1, null);
    doc.setProp(id, 'Position', pv('UDim2', [1, 30, 0, 0]));
    const r = reviewGui(doc, screen, measure, [['iPhone', 844, 390]]);
    expect(r.join(' ')).toMatch(/20 pixels on iPhone.*off the edge/);
  });
});
