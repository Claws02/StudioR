import { useState } from 'react';
import { editor, type TerrainTool, useEditorVersion } from '@/editor/editor';
import { type Landscape, makeLandscape } from '@/scene/terrain/landscape';
import { TERRAIN_COLORS } from '@/scene/terrain/mesh';
import { TERRAIN_MATERIALS } from '@/scene/terrain/voxels';
import { viewport } from './ViewportPane';
import { Segmented } from './ui';

const TOOLS: [TerrainTool, string][] = [['grow', 'Raise'], ['erode', 'Lower'], ['smooth', 'Smooth'], ['flatten', 'Flatten'], ['paint', 'Paint']];
/** Brush settings, and whole landscapes from a seed. */
export function TerrainPanel() {
  useEditorVersion();
  const t = editor.terrain, set = (p: Partial<typeof t>) => editor.set({ terrain: { ...t, ...p }, tool: 'terrain' });
  const [gen, setGen] = useState<Landscape>({ kind: 'island', size: 320, height: 60, seed: 7 });
  const run = () => { if (!viewport) return; const v = viewport; v.voxels.clear(); makeLandscape(v.voxels, gen); v.view.setTerrain(v.voxels, null); v.saveTerrain(`Make ${gen.kind}`); v.invalidate(); editor.toast('Terrain made. Undo brings back what was there.', 'ok'); };
  return <div className="scroll grid min-h-0 flex-1 content-start gap-3 p-3 pb-24">
    <Segmented label="Brush" value={t.tool} onChange={(v) => set({ tool: v })} options={TOOLS} />
    <label className="grid gap-1"><span className="label">Size: {t.radius} studs</span><input type="range" min={6} max={48} step={2} value={t.radius} onChange={(e) => set({ radius: Number(e.target.value) })} className="accent-[var(--c-primary)]" /></label>
    <label className="grid gap-1"><span className="label">Strength: {Math.round(t.strength * 100)}%</span><input type="range" min={0.05} max={1} step={0.05} value={t.strength} onChange={(e) => set({ strength: Number(e.target.value) })} className="accent-[var(--c-primary)]" /></label>
    <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Terrain material">{TERRAIN_MATERIALS.map((m, i) => i > 0 && <button key={m} type="button" role="radio" aria-checked={t.material === m} className={`rounded-md p-1 text-[11px] ${t.material === m ? 'ring-2 ring-primary' : ''}`} onClick={() => set({ material: m })}><i className="mb-0.5 block h-7 rounded" style={{ background: `rgb(${TERRAIN_COLORS[i]!.join()})` }} />{m}</button>)}</div>
    <button type="button" className={`btn ${editor.tool === 'terrain' ? 'btn-main' : 'btn-line'}`} onClick={() => editor.set({ tool: editor.tool === 'terrain' ? 'select' : 'terrain' })}>{editor.tool === 'terrain' ? 'Brush is on. Tap to put it down' : 'Pick up the brush'}</button>
    <p className="text-[12px] text-muted">One finger or Pencil sculpts, two fingers move the view.</p>
    <hr className="border-line" />
    <h3 className="font-semibold">Make a landscape</h3>
    <Segmented label="Landscape" value={gen.kind} onChange={(kind) => setGen({ ...gen, kind })} options={[['island', 'Island'], ['hills', 'Hills'], ['desert', 'Desert'], ['snow', 'Snow']]} />
    <label className="grid gap-1"><span className="label">Width: {gen.size} studs</span><input type="range" min={128} max={768} step={64} value={gen.size} onChange={(e) => setGen({ ...gen, size: Number(e.target.value) })} className="accent-[var(--c-primary)]" /></label>
    <label className="grid gap-1"><span className="label">Height: {gen.height} studs</span><input type="range" min={16} max={160} step={8} value={gen.height} onChange={(e) => setGen({ ...gen, height: Number(e.target.value) })} className="accent-[var(--c-primary)]" /></label>
    <label className="flex items-center gap-2"><span className="label">Seed</span><input type="number" className="field" value={gen.seed} onChange={(e) => setGen({ ...gen, seed: Number(e.target.value) || 0 })} onKeyDown={(e) => e.stopPropagation()} /></label>
    <button type="button" className="btn btn-main" onClick={run}>Replace terrain with this</button>
  </div>;
}
