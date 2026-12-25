import { lazy, Suspense, useMemo, useState } from 'react';
import { editor, type InsertKind, useEditorVersion } from '@/editor/editor';
import { classNames, isCreatable, isDeprecated, isService } from '@/scene/reflection';
import { ClassIcon } from './icons';

const PARTS: [InsertKind, string][] = [['Block', 'Block'], ['Ball', 'Ball'], ['Cylinder', 'Cylinder'], ['Wedge', 'Wedge'], ['CornerWedge', 'Corner wedge'], ['Truss', 'Truss'], ['SpawnLocation', 'Spawn'], ['Seat', 'Seat']];
const SHAPE: Record<InsertKind, string> = { Block: 'M4 9l8-4 8 4v8l-8 4-8-4zM4 9l8 4 8-4M12 13v8', Ball: 'M12 3a9 9 0 100 18 9 9 0 000-18M3 12c4 3 14 3 18 0', Cylinder: 'M5 6c0-4 14-4 14 0v12c0 4-14 4-14 0zM5 6c0 4 14 4 14 0', Wedge: 'M3 19h18L18 6zM3 19l3-3 12-10', CornerWedge: 'M3 19h18L14 5zM14 5v11l-11 3M14 16l7 3', Truss: 'M7 2v20M17 2v20M7 4l10 4M7 8l10 4M7 12l10 4M7 16l10 4M17 4L7 8M17 8L7 12M17 12L7 16M17 16L7 20', SpawnLocation: 'M3 15l9-4 9 4-9 4zM12 3v8M9 8l3 3 3-3', Seat: 'M5 13h14v5H5zM5 13V5h3v8M5 18v3M19 18v3' };
const GROUPS: [string, string[]][] = [
  ['Scripts', ['Script', 'LocalScript', 'ModuleScript', 'RemoteEvent', 'RemoteFunction', 'BindableEvent']],
  ['World', ['Model', 'Folder', 'Tool', 'ClickDetector', 'ProximityPrompt', 'Attachment', 'Sound', 'Humanoid']],
  ['Light and effects', ['PointLight', 'SpotLight', 'SurfaceLight', 'Fire', 'Smoke', 'Sparkles', 'ParticleEmitter', 'Decal', 'Texture', 'Atmosphere']],
  ['Joints and physics', ['WeldConstraint', 'Weld', 'Motor6D', 'HingeConstraint', 'SpringConstraint', 'RopeConstraint', 'PrismaticConstraint', 'BallSocketConstraint', 'AlignPosition', 'AlignOrientation', 'LinearVelocity', 'VectorForce']],
  ['Interface', ['ScreenGui', 'Frame', 'TextLabel', 'TextButton', 'TextBox', 'ImageLabel', 'ScrollingFrame', 'BillboardGui', 'SurfaceGui', 'UIListLayout', 'UIGridLayout', 'UICorner', 'UIStroke', 'UIPadding']],
  ['Values', ['IntValue', 'NumberValue', 'StringValue', 'BoolValue', 'ObjectValue']],
];
const Ready = lazy(() => import('./Ready').then((m) => ({ default: m.Ready })));
export function Insert({ done }: { done?: () => void }) {
  useEditorVersion();
  const [q, setQ] = useState(''), f = q.trim().toLowerCase();
  const all = useMemo(() => classNames().filter((c) => isCreatable(c) && !isService(c) && !isDeprecated(c)).sort(), []);
  const found = f ? all.filter((c) => c.toLowerCase().includes(f)).sort((a, b) => a.length - b.length).slice(0, 60) : [];
  const add = (cls: string) => { if (editor.insert(cls)) { editor.toast(`Added ${cls} to ${editor.doc.path(editor.doc.need(editor.selection[0]!).parent!)}`, 'ok'); done?.(); } };
  const chip = (c: string) => <button key={c} type="button" className="btn btn-line !justify-start text-[13px]" onClick={() => add(c)}><ClassIcon cls={c} />{c}</button>;
  return <div className="scroll min-h-0 flex-1 p-3 pb-24">
    <input className="field mb-3" type="search" placeholder={`Search all ${all.length} Roblox objects`} aria-label="Search objects to insert" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && found[0]) add(found[0]); }} />
    {f ? <div className="grid grid-cols-2 gap-1.5">{found.map(chip)}{!found.length && <p className="text-muted">Nothing called “{q}”.</p>}</div> : <>
      <div className="grid grid-cols-4 gap-1.5">{PARTS.map(([k, n]) => <button key={k} type="button" className="btn btn-line !h-[74px] !flex-col !gap-1 !px-1 text-[12px]" onClick={() => { editor.insertPart(k); done?.(); }}><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden><path d={SHAPE[k]} /></svg>{n}</button>)}</div>
      <Suspense fallback={null}><Ready done={done} /></Suspense>
      {GROUPS.map(([g, list]) => <section key={g}><h3 className="label pt-3 pb-1.5 font-semibold">{g}</h3><div className="grid grid-cols-2 gap-1.5">{list.map(chip)}</div></section>)}
    </>}
  </div>;
}
