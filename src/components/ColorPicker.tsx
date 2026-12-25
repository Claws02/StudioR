import { useRef, useState } from 'react';
import { BRICK_COLORS } from '@/scene/values/tables';
import { hexToRgb, rgbToHex, type Vec3 } from '@/scene/values/types';
import { Commit } from './ui';

function toHsv([r, g, b]: Vec3): Vec3 {
  const R = r / 255, G = g / 255, B = b / 255, m = Math.max(R, G, B), d = m - Math.min(R, G, B);
  const h = d === 0 ? 0 : m === R ? ((G - B) / d + 6) % 6 : m === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, m ? d / m : 0, m];
}
function toRgb([h, s, v]: Vec3): Vec3 { const f = (n: number) => { const k = (n + h / 60) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255); }; return [f(5), f(3), f(1)]; }
const COMMON = [1, 194, 26, 21, 106, 24, 119, 37, 28, 23, 1019, 104, 1032, 192, 38, 5, 226, 151, 11, 1003];
const recent: string[] = [];

/** Colour square, hue strip, hex and Roblox's BrickColor palette. Built for fingers and Pencil. */
export function ColorPicker({ value, onChange }: { value: Vec3; onChange: (rgb: Vec3, done: boolean) => void }) {
  const [hsv, setHsv] = useState<Vec3>(() => toHsv(value));
  const seen = useRef(value.join());
  if (seen.current !== value.join()) { seen.current = value.join(); if (toRgb(hsv).join() !== value.join()) setHsv(toHsv(value)); }
  const [all, setAll] = useState(false);
  const set = (next: Vec3, done: boolean) => { setHsv(next); const rgb = toRgb(next); seen.current = rgb.join(); onChange(rgb, done); if (done) { const h = rgbToHex(rgb), i = recent.indexOf(h); if (i >= 0) recent.splice(i, 1); recent.unshift(h); recent.length = Math.min(recent.length, 10); } };
  const track = (fn: (x: number, y: number) => Vec3) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); set(fn((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height), false); },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const r = e.currentTarget.getBoundingClientRect(); set(fn((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height), false); },
    onPointerUp: () => set(hsv, true),
  });
  const c1 = (n: number) => Math.max(0, Math.min(1, n));
  const pick = (rgb: Vec3) => set(toHsv(rgb), true);
  const chip = (rgb: Vec3, name: string) => <button key={name} type="button" title={name} aria-label={name} onClick={() => pick(rgb)} className="aspect-square rounded shadow-[inset_0_0_0_1px_#0004]" style={{ background: rgbToHex(rgb) }} />;
  return <div className="grid gap-2 py-2">
    <div {...track((x, y) => [hsv[0], c1(x), c1(1 - y)])} role="slider" aria-label="Saturation and brightness" aria-valuetext={rgbToHex(value)} tabIndex={0} className="relative h-36 touch-none rounded-lg" style={{ background: `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${hsv[0]} 100% 50%))` }}
      onKeyDown={(e) => { const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set([hsv[0], c1(hsv[1] + d[0]!), c1(hsv[2] + d[1]!)], true); } }}>
      <i className="pointer-events-none absolute size-5 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#000]" style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: rgbToHex(value) }} />
    </div>
    <div {...track((x) => [c1(x) * 359.9, hsv[1] || 1, hsv[2] || 1])} role="slider" aria-label="Hue" aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv[0])} tabIndex={0} className="relative h-7 touch-none rounded-lg" style={{ background: 'linear-gradient(to right,red,#ff0,#0f0,#0ff,#00f,#f0f,red)' }}
      onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? -4 : e.key === 'ArrowRight' ? 4 : 0; if (d) { e.preventDefault(); e.stopPropagation(); set([(hsv[0] + d + 360) % 360, hsv[1], hsv[2]], true); } }}>
      <i className="pointer-events-none absolute top-0 h-full w-2 -translate-x-1/2 rounded border-2 border-white shadow-[0_0_0_1px_#000]" style={{ left: `${hsv[0] / 3.6}%` }} />
    </div>
    <div className="flex items-center gap-2"><Commit label="Hex colour" mono value={rgbToHex(value)} onCommit={(t) => { const c = hexToRgb(t); if (c) pick(c); }} />{recent.slice(0, 6).map((h) => <span key={h} className="w-7 shrink-0 grid">{chip(hexToRgb(h)!, h)}</span>)}</div>
    <div className={`grid grid-cols-10 gap-1 ${all ? 'scroll max-h-44' : ''}`}>{(all ? BRICK_COLORS : COMMON.map((n) => BRICK_COLORS.find((b) => b[1] === n)!).filter(Boolean)).map((b) => chip([b[2], b[3], b[4]], b[0]))}</div>
    <button type="button" className="text-left text-[12px] text-muted underline" onClick={() => setAll(!all)}>{all ? 'Fewer colours' : 'All 208 BrickColors'}</button>
  </div>;
}
