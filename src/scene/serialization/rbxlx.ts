import { fromBase64, toBase64 } from '@/shared/bytes';
import { md5 } from '@/shared/md5';
import { type Node, type SceneDoc } from '../doc';
import { type CFrameArray, type PropValue, type Vec3, pv } from '../values/types';
import { exportItem, type RawFile, type RawItem } from './items';
import { escapeXml, parseXml, type XmlEl } from './xml';

const CF = ['X', 'Y', 'Z', 'R00', 'R01', 'R02', 'R10', 'R11', 'R12', 'R20', 'R21', 'R22'];
const PHYS = ['Density', 'Friction', 'Elasticity', 'FrictionWeight', 'ElasticityWeight', 'AcousticAbsorption'];

// ---------------------------------------------------------------- numbers
export function parseNum(s: string | undefined): number {
  const t = (s ?? '').trim();
  const u = t.toUpperCase();
  if (u === 'INF' || u === '+INF') return Infinity;
  if (u === '-INF') return -Infinity;
  if (u === 'NAN' || u === '-NAN' || u === '-NAN(IND)') return NaN;
  const n = Number(t);
  if (t === '' || Number.isNaN(n)) throw new Error(`"${t.slice(0, 20)}" is not a number`);
  return n;
}
const f32 = (s: string | undefined) => Math.fround(parseNum(s));
/** Shortest text that reads back as the same 32-bit float. */
export function fmt32(x: number): string {
  if (!Number.isFinite(x)) return Number.isNaN(x) ? 'NAN' : x > 0 ? 'INF' : '-INF';
  const f = Math.fround(x);
  if (Object.is(f, -0)) return '-0';
  for (let p = 6; p < 10; p++) { const s = Number(f.toPrecision(p)); if (Math.fround(s) === f) return String(s); }
  return String(f);
}
const fmt64 = (x: number) => (Number.isFinite(x) ? (Object.is(x, -0) ? '-0' : String(x)) : Number.isNaN(x) ? 'NAN' : x > 0 ? 'INF' : '-INF');

// ---------------------------------------------------------------- reading
const kid = (e: XmlEl, tag: string) => e.children.find((c) => c.tag === tag);
const kidText = (e: XmlEl, tag: string) => {
  const k = kid(e, tag);
  if (!k) throw new Error(`<${e.tag}> has no <${tag}>`);
  return k.text;
};
const vec = (e: XmlEl, keys: string[]) => keys.map((k) => f32(kidText(e, k)));
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).map(f32);
const cframe = (e: XmlEl) => vec(e, CF) as CFrameArray;

function contentText(e: XmlEl): string {
  const u = kid(e, 'url') ?? kid(e, 'uri');
  return u ? u.text : e.children.length ? '' : e.text.trim();
}

function readProp(e: XmlEl, shared: Map<string, string>, src: string): PropValue {
  switch (e.tag) {
    case 'string': return pv('string', e.text);
    case 'ProtectedString': return pv('ProtectedString', e.text);
    case 'BinaryString': return pv('BinaryString', toBase64(fromBase64(e.text)));
    case 'bool': return pv('bool', e.text.trim().toLowerCase() === 'true');
    case 'int': return pv('int', Math.trunc(parseNum(e.text)));
    case 'int64': return pv('int64', String(BigInt(e.text.trim() || '0')));
    case 'float': return pv('float', f32(e.text));
    case 'double': return pv('double', parseNum(e.text));
    case 'token': return pv('token', Math.trunc(parseNum(e.text)));
    case 'BrickColor': return pv('BrickColor', Math.trunc(parseNum(e.text)));
    case 'Vector2': return pv('Vector2', vec(e, ['X', 'Y']) as [number, number]);
    case 'Vector3': return pv('Vector3', vec(e, ['X', 'Y', 'Z']) as Vec3);
    case 'Vector3int16': return pv('Vector3int16', vec(e, ['X', 'Y', 'Z']) as Vec3);
    case 'CoordinateFrame': case 'CFrame': return pv('CFrame', cframe(e));
    case 'OptionalCoordinateFrame': { const c = kid(e, 'CFrame'); return pv('OptionalCFrame', c ? cframe(c) : null); }
    case 'Color3': {
      if (!e.children.length) { const n = Number(e.text.trim()) >>> 0; return pv('Color3', [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]); }
      return pv('Color3', vec(e, ['R', 'G', 'B']) as Vec3);
    }
    case 'Color3uint8': { const n = Number(e.text.trim()) >>> 0; return pv('Color3uint8', [(n >> 16) & 255, (n >> 8) & 255, n & 255]); }
    case 'UDim': return pv('UDim', [f32(kidText(e, 'S')), Math.trunc(parseNum(kidText(e, 'O')))]);
    case 'UDim2': return pv('UDim2', [f32(kidText(e, 'XS')), Math.trunc(parseNum(kidText(e, 'XO'))), f32(kidText(e, 'YS')), Math.trunc(parseNum(kidText(e, 'YO')))]);
    case 'Rect2D': { const a = kid(e, 'min')!, b = kid(e, 'max')!; return pv('Rect', [...vec(a, ['X', 'Y']), ...vec(b, ['X', 'Y'])] as [number, number, number, number]); }
    case 'Ray': return pv('Ray', [...vec(kid(e, 'origin')!, ['X', 'Y', 'Z']), ...vec(kid(e, 'direction')!, ['X', 'Y', 'Z'])] as [number, number, number, number, number, number]);
    case 'Faces': return pv('Faces', parseNum(kidText(e, 'faces')));
    case 'Axes': return pv('Axes', parseNum(kidText(e, 'axes')));
    case 'NumberRange': { const w = words(e.text); return pv('NumberRange', [w[0]!, w[1]!]); }
    case 'NumberSequence': { const w = words(e.text), o: Vec3[] = []; for (let i = 0; i + 2 < w.length; i += 3) o.push([w[i]!, w[i + 1]!, w[i + 2]!]); return pv('NumberSequence', o); }
    case 'ColorSequence': { const w = words(e.text), o: [number, number, number, number, number][] = []; for (let i = 0; i + 4 < w.length; i += 5) o.push([w[i]!, w[i + 1]!, w[i + 2]!, w[i + 3]!, w[i + 4]!]); return pv('ColorSequence', o); }
    case 'PhysicalProperties': {
      if (kidText(e, 'CustomPhysics').trim().toLowerCase() !== 'true') return pv('PhysicalProperties', null);
      return pv('PhysicalProperties', PHYS.map((k) => (kid(e, k) ? f32(kidText(e, k)) : 1)) as [number, number, number, number, number, number]);
    }
    case 'Ref': { const r = e.text.trim(); return pv('Ref', r === 'null' || r === '' ? null : r); }
    case 'SharedString': case 'NetAssetRef': { const key = e.text.trim(); return pv(e.tag, shared.get(key) ?? ''); }
    case 'UniqueId': { const h = e.text.trim().toLowerCase(); if (!/^[0-9a-f]{32}$/.test(h)) throw new Error('bad UniqueId'); return pv('UniqueId', h); }
    case 'SecurityCapabilities': return pv('SecurityCapabilities', String(BigInt(e.text.trim() || '0')));
    case 'Font': {
      const cached = kid(e, 'CachedFaceId');
      return pv('Font', { family: contentText(kid(e, 'Family')!), weight: parseNum(kidText(e, 'Weight')), style: kidText(e, 'Style').trim() === 'Italic' ? 'Italic' : 'Normal', cached: cached ? contentText(cached) : '' });
    }
    case 'ContentId': return pv('ContentId', contentText(e));
    case 'Content': {
      const ref = kid(e, 'Ref');
      if (ref) return pv('Content', ref.text.trim() === 'null' ? null : { ref: ref.text.trim() });
      const u = contentText(e);
      return pv('Content', u ? { uri: u } : null);
    }
    case 'AssetContentMap': {
      const a = JSON.parse(e.text || '[]') as { key: string; data: string }[];
      return pv('AssetContentMap', { entries: a.map((x) => ({ key: String(x.key), data: toBase64(fromBase64(String(x.data))) })) });
    }
    default: return pv('RawXml', { tag: e.tag, xml: src.slice(e.from, e.to) });
  }
}

export function readRbxlx(src: string): RawFile {
  const doc = parseXml(src);
  const root = doc.children.find((c) => c.tag === 'roblox');
  if (!root) throw new Error('This is not a Roblox XML file: it has no <roblox> element');
  if (root.attrs['version'] !== '4') throw new Error(`This Roblox XML file is version ${root.attrs['version'] ?? 'unknown'}; StudioR reads version 4`);
  const file: RawFile = { format: 'rbxlx', meta: {}, items: [], notes: [] };
  const shared = new Map<string, string>();
  for (const s of root.children) if (s.tag === 'SharedStrings') for (const x of s.children) shared.set((x.attrs['md5'] ?? '').trim(), toBase64(fromBase64(x.text)));
  let auto = 0;
  const seen = new Set<string>();
  const item = (e: XmlEl): RawItem => {
    let ref = e.attrs['referent'] ?? '';
    if (!ref || seen.has(ref)) ref = `__auto${auto++}`;
    seen.add(ref);
    const out: RawItem = { cls: e.attrs['class'] ?? 'Folder', ref, props: {}, children: [] };
    for (const c of e.children) {
      if (c.tag === 'Item') out.children.push(item(c));
      else if (c.tag === 'Properties') {
        for (const p of c.children) {
          const name = p.attrs['name'];
          if (!name) continue;
          try { out.props[name] = readProp(p, shared, src); } catch (err) {
            out.props[name] = pv('RawXml', { tag: p.tag, xml: src.slice(p.from, p.to) });
            file.notes.push(`${out.cls}.${name} could not be read (${(err as Error).message}); kept word for word`);
          }
        }
      }
    }
    return out;
  };
  for (const c of root.children) {
    if (c.tag === 'Meta') file.meta[c.attrs['name'] ?? ''] = c.text;
    else if (c.tag === 'Item') file.items.push(item(c));
  }
  return file;
}

// ---------------------------------------------------------------- writing
const cdata = (s: string) => (s.includes(']]>') || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(s) ? escapeXml(s) : `<![CDATA[${s}]]>`);

class Writer {
  out: string[] = [];
  shared = new Map<string, string>();
  constructor(private refs: Map<string, string>) {}
  private open(tag: string, name: string, body: string) { this.out.push(`<${tag} name="${escapeXml(name)}">${body}</${tag}>\n`); }
  private kids(names: readonly string[], v: readonly number[], f = fmt32) { return names.map((n, i) => `<${n}>${f(v[i]!)}</${n}>`).join(''); }
  prop(name: string, p: PropValue) {
    const k = this.kids.bind(this);
    switch (p.t) {
      case 'string': return this.open('string', name, escapeXml(p.v));
      case 'ProtectedString': return this.open('ProtectedString', name, cdata(p.v));
      case 'BinaryString': return this.open('BinaryString', name, p.v);
      case 'bool': return this.open('bool', name, String(p.v));
      case 'int': case 'token': case 'BrickColor': return this.open(p.t === 'token' ? 'token' : 'int', name, String(p.v));
      case 'int64': case 'SecurityCapabilities': return this.open(p.t, name, p.v);
      case 'float': return this.open('float', name, fmt32(p.v));
      case 'double': return this.open('double', name, fmt64(p.v));
      case 'Vector2': return this.open('Vector2', name, k(['X', 'Y'], p.v));
      case 'Vector3': case 'Vector3int16': return this.open(p.t, name, k(['X', 'Y', 'Z'], p.v));
      case 'CFrame': return this.open('CoordinateFrame', name, k(CF, p.v));
      case 'OptionalCFrame': return this.open('OptionalCoordinateFrame', name, p.v ? `<CFrame>${k(CF, p.v)}</CFrame>` : '');
      case 'Color3': return this.open('Color3', name, k(['R', 'G', 'B'], p.v));
      case 'Color3uint8': return this.open('Color3uint8', name, String(((255 << 24) | (p.v[0] << 16) | (p.v[1] << 8) | p.v[2]) >>> 0));
      case 'UDim': return this.open('UDim', name, `<S>${fmt32(p.v[0])}</S><O>${p.v[1]}</O>`);
      case 'UDim2': return this.open('UDim2', name, `<XS>${fmt32(p.v[0])}</XS><XO>${p.v[1]}</XO><YS>${fmt32(p.v[2])}</YS><YO>${p.v[3]}</YO>`);
      case 'Rect': return this.open('Rect2D', name, `<min>${k(['X', 'Y'], p.v.slice(0, 2))}</min><max>${k(['X', 'Y'], p.v.slice(2))}</max>`);
      case 'Ray': return this.open('Ray', name, `<origin>${k(['X', 'Y', 'Z'], p.v.slice(0, 3))}</origin><direction>${k(['X', 'Y', 'Z'], p.v.slice(3))}</direction>`);
      case 'Faces': return this.open('Faces', name, `<faces>${p.v}</faces>`);
      case 'Axes': return this.open('Axes', name, `<axes>${p.v}</axes>`);
      case 'NumberRange': return this.open('NumberRange', name, p.v.map(fmt32).join(' ') + ' ');
      case 'NumberSequence': return this.open('NumberSequence', name, p.v.flat().map(fmt32).join(' ') + ' ');
      case 'ColorSequence': return this.open('ColorSequence', name, p.v.flat().map(fmt32).join(' ') + ' ');
      case 'PhysicalProperties': return this.open('PhysicalProperties', name, p.v ? `<CustomPhysics>true</CustomPhysics>${k(PHYS, p.v)}` : '<CustomPhysics>false</CustomPhysics>');
      case 'Ref': return this.open('Ref', name, (p.v && this.refs.get(p.v)) || 'null');
      case 'SharedString': case 'NetAssetRef': {
        const key = toBase64(md5(fromBase64(p.v)));
        this.shared.set(key, p.v);
        return this.open(p.t, name, key);
      }
      case 'UniqueId': return this.open('UniqueId', name, p.v);
      case 'Font': return this.open('Font', name, `<Family><url>${escapeXml(p.v.family)}</url></Family><Weight>${p.v.weight}</Weight><Style>${p.v.style}</Style>${p.v.cached ? `<CachedFaceId><url>${escapeXml(p.v.cached)}</url></CachedFaceId>` : ''}`);
      case 'ContentId': return this.open('ContentId', name, p.v ? `<url>${escapeXml(p.v)}</url>` : '<null></null>');
      case 'Content': {
        const ref = p.v && 'ref' in p.v ? this.refs.get(p.v.ref) : undefined;
        return this.open('Content', name, p.v && 'uri' in p.v ? `<uri>${escapeXml(p.v.uri)}</uri>` : ref ? `<Ref>${ref}</Ref>` : '<null></null>');
      }
      case 'AssetContentMap':
        if (p.v.bundle && !p.v.entries.length) throw new Error(`${name} points at a terrain bundle on Roblox, which the XML format cannot hold. Export as .rbxl instead.`);
        return this.open('AssetContentMap', name, escapeXml(JSON.stringify(p.v.entries)));
      case 'RawXml': return this.open(p.v.tag, name, p.v.xml);
      case 'EnumItem': throw new Error('EnumItem is only valid as an attribute');
    }
  }
}

/** Writes instances (and everything under them) as Roblox XML. */
export function writeRbxlx(doc: SceneDoc, tops: string[], fileMeta: Record<string, string> = {}): string {
  const refs = new Map<string, string>();
  for (const t of tops) for (const n of doc.walk(t)) refs.set(n.id, 'RBX' + n.id.toUpperCase().padStart(32, '0'));
  const w = new Writer(refs);
  w.out.push('<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">\n');
  for (const [k, v] of Object.entries(fileMeta)) w.out.push(`<Meta name="${escapeXml(k)}">${escapeXml(v)}</Meta>\n`);
  const item = (n: Node) => {
    w.out.push(`<Item class="${escapeXml(n.cls)}" referent="${refs.get(n.id)}">\n<Properties>\n`);
    for (const [name, v] of exportItem(n).props) w.prop(name, v);
    w.out.push('</Properties>\n');
    for (const c of n.children) item(doc.need(c));
    w.out.push('</Item>\n');
  };
  for (const t of tops) item(doc.need(t));
  if (w.shared.size) {
    w.out.push('<SharedStrings>\n');
    for (const [k, v] of [...w.shared].sort((a, b) => (a[0] < b[0] ? -1 : 1))) w.out.push(`<SharedString md5="${k}">${v}</SharedString>\n`);
    w.out.push('</SharedStrings>\n');
  }
  w.out.push('</roblox>');
  return w.out.join('');
}
