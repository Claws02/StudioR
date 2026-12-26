import { type ReactNode, useMemo, useState } from 'react';
import { ChevronRight, Code, Crosshair, Plus, X } from 'lucide-react';
import { editor, useEditorVersion } from '@/editor/editor';
import { ancestry, defaultValue, enumItems, isA, type PropInfo, propsOf } from '@/scene/reflection';
import groups from '@/scene/reflection/groups.json';
import { brickColorByNumber, type CFrameArray, nearestBrickColor, type PropValue, pv, rgbToHex, type ValueType, type Vec3, zeroValue } from '@/scene/values/types';
import { fromOrientation, pos, roundCF, toOrientation, withPos } from '@/shared/cframe';
import { MaterialAtlas } from '@/scene/render/textures';
import { isScript } from '@/scripting/project';
import { ClassIcon } from './icons';
import { ColorPicker } from './ColorPicker';
import { Commit, Empty } from './ui';

const fmt = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : n > 0 ? 'inf' : '-inf');
/** Numbers accept simple sums, such as 4*3+0.5. */
export function parseNumber(t: string): number | null {
  const s = t.trim().toLowerCase();
  if (s === 'inf') return Infinity;
  if (s === '-inf') return -Infinity;
  if (!/^[\d\s+\-*/().e]+$/.test(s)) return null;
  let i = 0;
  const peek = () => { while (s[i] === ' ') i++; return s[i]; };
  const atom = (): number => {
    const c = peek();
    if (c === '(') { i++; const v = sum(); if (peek() !== ')') return NaN; i++; return v; }
    if (c === '-') { i++; return -atom(); }
    if (c === '+') { i++; return atom(); }
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(s.slice(i));
    if (!m) return NaN;
    i += m[0].length;
    return Number(m[0]);
  };
  const prod = (): number => { let v = atom(); for (;;) { const c = peek(); if (c === '*') { i++; v *= atom(); } else if (c === '/') { i++; v /= atom(); } else return v; } };
  const sum = (): number => { let v = prod(); for (;;) { const c = peek(); if (c === '+') { i++; v += prod(); } else if (c === '-') { i++; v -= prod(); } else return v; } };
  const v = sum();
  return peek() === undefined && Number.isFinite(v) ? v : null;
}

const HIDE = new Set(['Name', 'Parent', 'ClassName', 'Tags', 'Attributes', 'AttributesSerialize', 'Source', 'UniqueId', 'HistoryId', 'SourceAssetId', 'Capabilities', 'Sandboxed', 'DefinesCapabilities', 'StudioRVoxels', 'Rotation', 'Origin', 'Velocity', 'RotVelocity', 'BrickColor', 'brickColor']);
const GROUP_ORDER = ['Transform', 'Appearance', 'Data', 'Text', 'Image', 'Behavior', 'Part', 'Collision', 'Assembly'];
const groupCache = new Map<string, Map<string, string>>();
function groupsOf(cls: string) {
  let m = groupCache.get(cls);
  if (!m) { m = new Map(); for (const c of ancestry(cls)) for (const [g, names] of Object.entries((groups as Record<string, Record<string, string[]>>)[c] ?? {})) for (const n of names) if (!m.has(n)) m.set(n, g); groupCache.set(cls, m); }
  return m;
}
/** Panel-only properties StudioR works out from CFrame. */
const TRANSFORM = ['Position', 'Orientation'];

function Row({ name, children, edited, tall }: { name: string; children: ReactNode; edited?: boolean; tall?: boolean }) {
  return <div className={`grid items-center gap-2 px-3 py-0.5 ${tall ? 'grid-cols-1' : 'grid-cols-[minmax(90px,38%)_1fr]'}`}><span className={`truncate text-[13px] ${edited ? 'font-semibold text-ink' : 'text-muted'}`} title={name}>{name}</span><div className="min-w-0">{children}</div></div>;
}
function Numbers({ label, names, values, onChange }: { label: string; names: string[]; values: (number | null)[]; onChange: (i: number, v: number) => void }) {
  return <div className="flex gap-1">{values.map((v, i) => <label key={i} className="relative min-w-0 flex-1"><span className="pointer-events-none absolute top-1/2 left-1.5 -translate-y-1/2 text-[10px] font-semibold text-muted">{names[i]}</span>
    <Commit numeric mono label={`${label} ${names[i]}`} value={v === null ? '—' : fmt(v)} className="!pr-1 !pl-5" onCommit={(t) => { const n = parseNumber(t); if (n !== null) onChange(i, n); else editor.toast(`"${t}" is not a number`, 'bad'); }} /></label>)}</div>;
}

const swatches = new Map<string, string>();
function MaterialPicker({ value, rgb, onPick }: { value: number | null; rgb: Vec3; onPick: (v: number) => void }) {
  const items = Object.entries(enumItems('Material')).filter(([n]) => n !== 'Air' && n !== 'Water').sort(([a], [b]) => (a < b ? -1 : 1));
  return <div className="grid grid-cols-5 gap-1 py-2">{items.map(([n, v]) => {
    const key = v + rgb.join();
    if (!swatches.has(key)) { if (swatches.size > 400) swatches.clear(); swatches.set(key, MaterialAtlas.swatch(v, rgb)); }
    return <button key={n} type="button" aria-pressed={v === value} onClick={() => onPick(v)} className={`overflow-hidden rounded-md text-center ${v === value ? 'ring-2 ring-primary' : ''}`}><img alt="" src={swatches.get(key)} className="aspect-square w-full" /><span className="block truncate px-0.5 py-0.5 text-[10px]">{n}</span></button>;
  })}</div>;
}

function Value({ ids, info, value, mixed }: { ids: string[]; info: PropInfo; value: PropValue; mixed: boolean }) {
  const [open, setOpen] = useState(false);
  const set = (v: PropValue) => editor.setProp(info.name, v, ids);
  const each = (fn: (old: PropValue, id: string) => PropValue) => editor.attempt(() => editor.doc.transact(`Set ${info.name}`, () => { for (const id of ids) editor.doc.setProp(id, info.name, fn(editor.doc.prop(id, info.name) ?? value, id)); }));
  const vec = (names: string[]) => <Numbers label={info.name} names={names} values={(value.v as number[]).slice(0, names.length).map((x, i) => (mixed && ids.some((id) => (editor.doc.prop(id, info.name)?.v as number[] | undefined)?.[i] !== x) ? null : x))}
    onChange={(i, n) => each((old) => { const a = [...(old.v as number[])]; a[i] = info.name === 'Size' && old.t === 'Vector3' ? Math.max(0.05, n) : n; return { t: old.t, v: a } as PropValue; })} />;
  switch (value.t) {
    case 'bool': return <button type="button" role="switch" aria-checked={value.v} aria-label={info.name} onClick={() => set(pv('bool', mixed ? true : !value.v))} className={`relative h-6 w-11 rounded-full ${mixed ? 'bg-line' : value.v ? 'bg-primary' : 'bg-raised'} shadow-[inset_0_0_0_1px_var(--c-border)]`}><i className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left] ${mixed ? 'left-3' : value.v ? 'left-[22px]' : 'left-0.5'}`} /></button>;
    case 'int': case 'float': case 'double': {
      const unit = /Transparency|Reflectance$/.test(info.name);
      return <div className="flex items-center gap-2">{unit && <input type="range" aria-label={info.name} min={0} max={1} step={0.01} value={value.v} className="min-w-0 flex-1 accent-[var(--c-primary)]" onChange={(e) => { const d = editor.doc.undoDepth, again = editor.doc.history[d - 1]?.label === `Set ${info.name}`; set(pv(value.t as 'float', Number(e.target.value))); if (again) editor.doc.mergeLast(d - 1); }} />}
        <Commit numeric mono label={info.name} className={unit ? '!w-16' : ''} value={mixed ? '—' : fmt(value.v)} onCommit={(t) => { const n = parseNumber(t); if (n === null) editor.toast(`"${t}" is not a number`, 'bad'); else set(pv(value.t as 'float', value.t === 'int' ? Math.round(n) : n)); }} /></div>;
    }
    case 'int64': return <Commit numeric mono label={info.name} value={value.v} onCommit={(t) => { if (/^-?\d+$/.test(t.trim())) set(pv('int64', t.trim())); }} />;
    case 'string': case 'ContentId': return <Commit label={info.name} value={mixed ? '—' : value.v} onCommit={(t) => set(pv(value.t as 'string', t))} />;
    case 'Content': return <Commit label={info.name} value={value.v && 'uri' in value.v ? value.v.uri : ''} placeholder="rbxassetid://" onCommit={(t) => set(pv('Content', t.trim() ? { uri: /^\d+$/.test(t.trim()) ? `rbxassetid://${t.trim()}` : t.trim() } : null))} />;
    case 'token': {
      if (info.enumName === 'Material') {
        const c = editor.doc.prop(ids[0]!, 'Color')?.v as Vec3 | undefined;
        return <><button type="button" aria-expanded={open} className="field text-left" onClick={() => setOpen(!open)}>{mixed ? '—' : Object.entries(enumItems('Material')).find(([, v]) => v === value.v)?.[0]}</button>{open && <MaterialPicker value={mixed ? null : value.v} rgb={c ?? [163, 162, 165]} onPick={(v) => set(pv('token', v))} />}</>;
      }
      return <select aria-label={info.name} className="field" value={mixed ? '' : value.v} onChange={(e) => set(pv('token', Number(e.target.value)))}>{mixed && <option value="">—</option>}{Object.entries(enumItems(info.enumName ?? '')).sort((a, b) => a[1] - b[1]).map(([n, v]) => <option key={n} value={v}>{n}</option>)}</select>;
    }
    case 'Color3': case 'Color3uint8': {
      const k = value.t === 'Color3' ? 255 : 1, rgb = value.v.map((x) => Math.round(x * k)) as Vec3, hex = rgbToHex(rgb);
      return <><button type="button" aria-expanded={open} className="field flex items-center gap-2 font-mono text-[13px]" onClick={() => setOpen(!open)}><i className="size-5 rounded shadow-[inset_0_0_0_1px_#0005]" style={{ background: mixed ? 'linear-gradient(135deg,#888 50%,#ccc 50%)' : hex }} />{mixed ? '—' : hex}</button>
        {open && <ColorPicker value={rgb} onChange={(c) => { const d = editor.doc.undoDepth, again = editor.doc.history[d - 1]?.label === `Set ${info.name}`; set(value.t === 'Color3' ? pv('Color3', c.map((x) => x / 255) as Vec3) : pv('Color3uint8', c)); if (again) editor.doc.mergeLast(d - 1); }} />}</>;
    }
    case 'BrickColor': { const b = brickColorByNumber(value.v); return <><button type="button" aria-expanded={open} className="field flex items-center gap-2" onClick={() => setOpen(!open)}><i className="size-5 rounded" style={{ background: rgbToHex([b[2], b[3], b[4]]) }} />{b[0]}</button>{open && <ColorPicker value={[b[2], b[3], b[4]]} onChange={(c, done) => { if (done) set(pv('BrickColor', nearestBrickColor(c))); }} />}</>; }
    case 'Vector3': case 'Vector3int16': return vec(['X', 'Y', 'Z']);
    case 'Vector2': return vec(['X', 'Y']);
    case 'UDim': return vec(['S', 'O']);
    case 'UDim2': return <div className="grid gap-1">{([['X', 0], ['Y', 2]] as const).map(([n, o]) => <div key={n} className="flex items-center gap-1"><span className="w-3 text-[11px] text-muted">{n}</span><Numbers label={`${info.name} ${n}`} names={['S', 'O']} values={value.v.slice(o, o + 2)} onChange={(i, x) => each((old) => { const a = [...(old.v as number[])]; a[o + i] = x; return { t: 'UDim2', v: a } as PropValue; })} /></div>)}</div>;
    case 'NumberRange': return vec(['A', 'B']);
    case 'Rect': return vec(['L', 'T', 'R', 'B']);
    case 'Ref': {
      const t = value.v ? editor.doc.get(value.v) : undefined, other = editor.selection.find((s) => !ids.includes(s));
      return <div className="flex gap-1"><button type="button" className="field flex items-center gap-1.5 truncate text-left" onClick={() => { if (t) editor.select([t.id]); }}>{t ? <><ClassIcon cls={t.cls} />{t.name}</> : <span className="text-muted">None</span>}</button>
        <button type="button" className="btn btn-line" aria-label={`Pick ${info.name}`} title="Pick the instance to point at" onClick={() => { pickRef(ids, info.name); }}><Crosshair size={16} /></button>{t && <button type="button" className="btn" aria-label={`Clear ${info.name}`} onClick={() => set(pv('Ref', null))}><X size={16} /></button>}{other && null}</div>;
    }
    case 'Font': return <div className="grid gap-1"><Commit label="Font family" value={value.v.family.replace(/^.*families\/|\.json$/g, '')} onCommit={(t) => set(pv('Font', { ...value.v, family: `rbxasset://fonts/families/${t.trim()}.json` }))} />
      <select aria-label="Font weight" className="field" value={value.v.weight} onChange={(e) => set(pv('Font', { ...value.v, weight: Number(e.target.value) }))}>{Object.entries(enumItems('FontWeight')).sort((a, b) => a[1] - b[1]).map(([n, v]) => <option key={n} value={v}>{n}</option>)}</select></div>;
    case 'PhysicalProperties': return value.v ? <div className="grid gap-1"><Numbers label="Physical" names={['D', 'F', 'E']} values={value.v.slice(0, 3)} onChange={(i, x) => each((old) => { const a = [...((old.v as number[] | null) ?? value.v!)]; a[i] = x; return { t: 'PhysicalProperties', v: a } as PropValue; })} /><button type="button" className="text-left text-[12px] underline" onClick={() => set(pv('PhysicalProperties', null))}>Use the material's own</button></div>
      : <button type="button" className="field text-left text-muted" onClick={() => set(pv('PhysicalProperties', [0.7, 0.3, 0.5, 1, 1, 1]))}>From material</button>;
    case 'NumberSequence': return <Commit mono label={info.name} value={value.v.map((k) => `${fmt(k[0])}:${fmt(k[1])}`).join(' ')} onCommit={(t) => { const ks = t.trim().split(/[\s,]+/).map((x) => x.split(':').map(Number)); if (ks.length >= 1 && ks.every((k) => k.every(Number.isFinite))) set(pv('NumberSequence', ks.length === 1 ? [[0, ks[0]![0]!, 0], [1, ks[0]![0]!, 0]] : ks.map((k) => [k[0]!, k[1] ?? 0, 0]))); else editor.toast('Write it as time:value pairs, such as 0:1 1:0', 'bad'); }} />;
    case 'ColorSequence': return <div className="grid grid-cols-2 gap-1">{[0, value.v.length - 1].map((i) => <label key={i} className="field flex items-center gap-1 text-[12px]"><input type="color" aria-label={`${info.name} ${i ? 'end' : 'start'}`} value={rgbToHex(value.v[i]!.slice(1, 4).map((x) => x * 255) as Vec3)} onChange={(e) => { const n = parseInt(e.target.value.slice(1), 16), c = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; set(pv('ColorSequence', value.v.map((k, j) => (j === i ? [k[0], c[0]!, c[1]!, c[2]!, 0] : k)))); }} />{i ? 'End' : 'Start'}</label>)}</div>;
    case 'Faces': case 'Axes': { const names = value.t === 'Faces' ? ['Right', 'Top', 'Back', 'Left', 'Bottom', 'Front'] : ['X', 'Y', 'Z']; return <div className="flex flex-wrap gap-1">{names.map((n, i) => <button key={n} type="button" aria-pressed={!!(value.v & (1 << i))} className="btn btn-line !min-h-0 !px-2 py-1 text-[12px]" onClick={() => set(pv(value.t as 'Faces', value.v ^ (1 << i)))}>{n}</button>)}</div>; }
    default: return <span className="block truncate font-mono text-[12px] text-muted" title="Kept exactly as it is in the file">{value.t} · kept as is</span>;
  }
}
/** Waits for the next selection and points a reference at it. */
function pickRef(ids: string[], name: string) {
  editor.toast('Tap the instance to point at');
  const was = editor.selection.join();
  const off = editor.subscribe(() => {
    if (editor.selection.join() === was) return;
    off();
    const to = editor.selection[0];
    if (to) queueMicrotask(() => { editor.setProp(name, pv('Ref', to), ids); editor.select(ids); });
  });
}

const ATTR_TYPES: [string, ValueType][] = [['Text', 'string'], ['Number', 'double'], ['Yes/no', 'bool'], ['Vector3', 'Vector3'], ['Colour', 'Color3']];
/** How a ready-made character behaves. Its Npc script reads these attributes when the game starts. */
function Person({ id }: { id: string }) {
  const { doc } = editor, n = doc.need(id), at = (k: string, d: string) => String(n.attrs[k]?.v ?? d), set = (k: string, v: PropValue) => doc.transact('Change character', () => doc.setAttrs(id, { [k]: v })), mode = at('Mode', 'Stand');
  const [lines, setLines] = useState(at('Lines', ''));
  return <section aria-label="Character" className="grid gap-2 border-b border-line p-3">
    <Row name="Does"><select className="field" aria-label="What the character does" value={mode} onChange={(e) => set('Mode', pv('string', e.target.value))}><option value="Stand">Stands still</option><option value="Wander">Wanders about</option><option value="Patrol">Walks a route</option><option value="Follow">Follows players</option></select></Row>
    {mode === 'Patrol' && <Row name="Route"><button type="button" className="btn btn-line" onClick={() => doc.transact('Add route point', () => { const f = doc.childNamed(id, 'Path')?.id ?? doc.create('Folder', id, { name: 'Path' }), k = doc.children(f).length + 1, root = doc.childNamed(id, 'HumanoidRootPart'), c = (root ? doc.prop(root.id, 'CFrame')!.v : [0, 3, 0]) as CFrameArray; const p = doc.create('Part', f, { name: `Point${String(k).padStart(2, '0')}`, props: { Size: pv('Vector3', [2, 0.4, 2]), CFrame: pv('CFrame', [c[0] + k * 8, c[1] - 2.8, c[2], 1, 0, 0, 0, 1, 0, 0, 0, 1]), Anchored: pv('bool', true), CanCollide: pv('bool', false), Transparency: pv('float', 0.5), Color: pv('Color3uint8', [63, 193, 255]) } }); editor.selection = [p]; })}>Add a point ({doc.children(doc.childNamed(id, 'Path')?.id ?? id).filter((c) => c.name.startsWith('Point')).length})</button></Row>}
    {mode !== 'Stand' && <Row name="Speed"><Commit numeric label="Speed" value={at('Speed', '10')} onCommit={(t) => { const v = parseNumber(t); if (v !== null) set('Speed', pv('double', Math.max(0, v))); }} /></Row>}
    {(mode === 'Wander' || mode === 'Follow') && <Row name="Range, studs"><Commit numeric label="Range" value={at('Range', '24')} onCommit={(t) => { const v = parseNumber(t); if (v !== null) set('Range', pv('double', Math.max(1, v))); }} /></Row>}
    <label className="grid gap-1 px-3 text-[13px] text-muted">Says, one line at a time<textarea className="field min-h-16 !text-ink" value={lines} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => setLines(e.target.value)} onBlur={() => { if (lines !== at('Lines', '')) set('Lines', pv('string', lines)); }} /></label>
  </section>;
}

export function Properties() {
  useEditorVersion();
  const [filter, setFilter] = useState('');
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set(['Surface Inputs', 'Surface', 'Assembly', 'Deprecated']));
  const [attr, setAttr] = useState<{ name: string; type: ValueType }>({ name: '', type: 'double' });
  const { doc } = editor, ids = editor.selection.filter((id) => doc.has(id)), nodes = ids.map((id) => doc.need(id));
  const classes = [...new Set(nodes.map((n) => n.cls))].join('|');
  const infos = useMemo(() => {
    if (!classes) return [];
    const lists = classes.split('|').map((c) => propsOf(c));
    return lists[0]!.filter((p) => !p.hidden && !p.migratesTo && !HIDE.has(p.name) && (p.serializes || !p.readOnly) && !(p.name === 'CFrame' && isA(classes.split('|')[0]!, 'BasePart')) && lists.every((l) => l.some((q) => q.name === p.name && q.fileType === p.fileType)));
  }, [classes]);
  if (!nodes.length) return <Empty>Select something in the world or the Explorer to see its properties.</Empty>;
  const one = nodes.length === 1 ? nodes[0]! : null, first = nodes[0]!, f = filter.toLowerCase(), parts = nodes.every((n) => isA(n.cls, 'BasePart') && n.cls !== 'Terrain');
  const by = new Map<string, ReactNode[]>();
  const push = (g: string, r: ReactNode) => { (by.get(g) ?? by.set(g, []).get(g)!).push(r); };
  const cat = groupsOf(first.cls);
  if (parts) for (const name of TRANSFORM) {
    if (f && !name.toLowerCase().includes(f)) continue;
    const read = (id: string) => { const c = doc.prop(id, 'CFrame')!.v as CFrameArray; return name === 'Position' ? pos(c) : toOrientation(c); }, a = read(ids[0]!);
    push('Transform', <Row key={name} name={name} edited><Numbers label={name} names={['X', 'Y', 'Z']} values={a.map((v, i) => (ids.every((id) => Math.abs(read(id)[i]! - v) < 1e-4) ? v : null))} onChange={(i, n) => editor.attempt(() => doc.transact(`Set ${name}`, () => { for (const id of ids) { const c = doc.prop(id, 'CFrame')!.v as CFrameArray, v = [...read(id)] as Vec3; v[i] = n; doc.setProp(id, 'CFrame', pv('CFrame', roundCF(name === 'Position' ? withPos(c, v) : fromOrientation(pos(c), v)))); } }))} /></Row>);
  }
  for (const info of infos) {
    if (f && !info.name.toLowerCase().includes(f)) continue;
    const raw = first.props[info.name] ?? defaultValue(first.cls, info.name) ?? zeroValue(info.fileType);
    if (raw.t === 'CFrame') { const c = raw.v; push(cat.get(info.name) ?? 'Data', <Row key={info.name} name={info.name} edited={!!first.props[info.name]}><Numbers label={info.name} names={['X', 'Y', 'Z']} values={pos(c)} onChange={(i, n) => { const v = pos(c); v[i] = n; editor.setProp(info.name, pv('CFrame', withPos(c, v)), ids); }} /></Row>); continue; }
    const mixed = nodes.length > 1 && ids.some((id) => JSON.stringify(doc.prop(id, info.name)?.v) !== JSON.stringify(raw.v));
    const g = info.deprecated ? 'Deprecated' : (cat.get(info.name) ?? 'Data');
    push(g, <Row key={info.name} name={info.name} edited={nodes.some((n) => n.props[info.name])}>{info.readOnly ? <span className="font-mono text-[12px] text-muted">{String(raw.v)}</span> : <Value ids={ids} info={info} value={raw} mixed={mixed} />}</Row>);
  }
  const order = [...by.keys()].sort((a, b) => (a === 'Deprecated' ? 1 : b === 'Deprecated' ? -1 : (GROUP_ORDER.indexOf(a) + 1 || 50) - (GROUP_ORDER.indexOf(b) + 1 || 50)));
  const unknown = one ? Object.entries(one.props).filter(([k, v]) => v.t === 'RawXml' || !propsOf(one.cls).some((p) => p.name === k)).map(([k]) => k).filter((k) => !HIDE.has(k)) : [];
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="grid gap-1.5 border-b border-line p-2">
      <div className="flex items-center gap-2"><ClassIcon cls={first.cls} size={18} />{one && one.parent !== 'root' ? <Commit label="Name" value={one.name} onCommit={(v) => editor.attempt(() => doc.transact('Rename', () => doc.rename(one.id, v)))} className="font-semibold" /> : <b className="flex-1 truncate px-1 py-1">{one ? one.name : `${nodes.length} selected`}</b>}<span className="shrink-0 text-[12px] text-muted">{one ? one.cls : classes.includes('|') ? 'mixed' : classes}</span></div>
      {one && isScript(one.cls) && <button type="button" className="btn btn-main" onClick={() => editor.openScript(one.id)}><Code size={16} />Edit code</button>}
      <input className="field" placeholder="Filter properties" aria-label="Filter properties" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
    </div>
    <div className="scroll min-h-0 flex-1 pb-24" key={ids.join()}>
      {one && !f && one.cls === 'Model' && one.attrs.Mode && doc.childNamed(one.id, 'Npc') && <Person id={one.id} />}
      {order.map((g) => { const open = !!f || !shut.has(g); return <section key={g}><button type="button" aria-expanded={open} className="flex w-full items-center gap-1 px-1.5 py-1.5 text-[12px] font-semibold tracking-wide text-muted uppercase" onClick={() => { const s = new Set(shut); if (s.has(g)) s.delete(g); else s.add(g); setShut(s); }}><ChevronRight size={14} className={open ? 'rotate-90' : ''} />{g}</button>{open && by.get(g)}</section>; })}
      {one && !f && <section className="border-t border-line pt-2"><h3 className="px-3 text-[12px] font-semibold tracking-wide text-muted uppercase">Attributes</h3>
        {Object.entries(one.attrs).map(([k, v]) => <Row key={k} name={k}><div className="flex gap-1"><div className="min-w-0 flex-1"><AttrValue id={one.id} name={k} value={v} /></div><button type="button" className="btn" aria-label={`Remove attribute ${k}`} onClick={() => editor.attempt(() => doc.transact('Remove attribute', () => doc.setAttrs(one.id, { [k]: null })))}><X size={15} /></button></div></Row>)}
        <form className="flex gap-1 px-3 py-1.5" onSubmit={(e) => { e.preventDefault(); if (!/^[\w.\-/]{1,100}$/.test(attr.name)) { editor.toast('Attribute names use letters, numbers and _', 'bad'); return; } editor.attempt(() => doc.transact('Add attribute', () => doc.setAttrs(one.id, { [attr.name]: zeroValue(attr.type) }))); setAttr({ ...attr, name: '' }); }}>
          <input className="field" placeholder="New attribute" aria-label="New attribute name" value={attr.name} onChange={(e) => setAttr({ ...attr, name: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
          <select className="field !w-28" aria-label="Attribute type" value={attr.type} onChange={(e) => setAttr({ ...attr, type: e.target.value as ValueType })}>{ATTR_TYPES.map(([n, t]) => <option key={t} value={t}>{n}</option>)}</select>
          <button type="submit" className="btn btn-line" aria-label="Add attribute"><Plus size={16} /></button></form>
        <h3 className="px-3 pt-2 text-[12px] font-semibold tracking-wide text-muted uppercase">Tags</h3>
        <div className="flex flex-wrap gap-1 px-3 py-1.5">{one.tags.map((t) => <button key={t} type="button" className="btn btn-line !min-h-8 text-[13px]" aria-label={`Remove tag ${t}`} onClick={() => doc.transact('Remove tag', () => doc.setTags(one.id, one.tags.filter((x) => x !== t)))}>{t}<X size={13} /></button>)}
          <div className="w-32"><Commit label="New tag" placeholder="Add tag" value="" onCommit={(t) => { if (t.trim()) doc.transact('Add tag', () => doc.setTags(one.id, [...one.tags, t.trim()])); }} /></div></div>
        {unknown.length > 0 && <p className="px-3 py-2 text-[12px] text-muted">{unknown.length} more value{unknown.length > 1 ? 's' : ''} StudioR does not edit ({unknown.slice(0, 6).join(', ')}{unknown.length > 6 ? '…' : ''}). They are kept and exported unchanged.</p>}
      </section>}
    </div>
  </div>;
}
function AttrValue({ id, name, value }: { id: string; name: string; value: PropValue }) {
  const set = (v: PropValue) => editor.attempt(() => editor.doc.transact('Set attribute', () => editor.doc.setAttrs(id, { [name]: v })));
  if (value.t === 'bool') return <button type="button" className="field text-left" onClick={() => set(pv('bool', !value.v))}>{value.v ? 'true' : 'false'}</button>;
  if (value.t === 'double' || value.t === 'float') return <Commit numeric mono label={name} value={fmt(value.v)} onCommit={(t) => { const n = parseNumber(t); if (n !== null) set(pv(value.t as 'double', n)); }} />;
  if (value.t === 'string') return <Commit label={name} value={value.v} onCommit={(t) => set(pv('string', t))} />;
  if (value.t === 'Vector3') return <Numbers label={name} names={['X', 'Y', 'Z']} values={value.v} onChange={(i, n) => { const a = [...value.v] as Vec3; a[i] = n; set(pv('Vector3', a)); }} />;
  if (value.t === 'Color3') return <input type="color" aria-label={name} className="field" value={rgbToHex(value.v.map((x) => x * 255) as Vec3)} onChange={(e) => { const n = parseInt(e.target.value.slice(1), 16); set(pv('Color3', [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255])); }} />;
  return <span className="font-mono text-[12px] text-muted">{value.t}</span>;
}
