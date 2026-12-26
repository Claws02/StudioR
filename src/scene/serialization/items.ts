import { fromBase64, toBase64, tryUtf8, utf8 } from '@/shared/bytes';
import { type Node, ROOT, type SceneDoc } from '../doc';
import { classExists, propInfo } from '../reflection';
import { LEGACY_FONTS } from '../values/tables';
import { type PropValue, type Props, type ValueType, brickColorByNumber, pv } from '../values/types';
import { decodeAttributes, decodeTags, encodeAttributes, encodeTags } from './attributes';

/** One instance as a file describes it, before names are matched to the reflection database. */
export interface RawItem {
  cls: string;
  ref: string;
  props: Record<string, PropValue>;
  children: RawItem[];
}

export interface RawFile {
  format: 'rbxlx' | 'rbxl';
  meta: Record<string, string>;
  items: RawItem[];
  notes: string[];
}

export interface ImportReport {
  format: RawFile['format'];
  instances: number;
  /** class name -> how many; kept in the project and written back, but shown as generic objects */
  unknownClasses: Record<string, number>;
  /** "Class.Property" -> how many; kept and written back */
  unknownProperties: Record<string, number>;
  /** Anything that could not be kept. Empty means nothing was lost. */
  losses: string[];
  notes: string[];
}

/** Converts between types that share a wire form. Returns null when the value cannot be that type. */
export function coerce(v: PropValue, to: ValueType): PropValue | null {
  if (v.t === to) return v;
  const text = (): string | null =>
    v.t === 'string' || v.t === 'ProtectedString' || v.t === 'ContentId' ? v.v : v.t === 'BinaryString' || v.t === 'SharedString' ? tryUtf8(fromBase64(v.v)) : null;
  switch (to) {
    case 'string': case 'ProtectedString': case 'ContentId': {
      if (v.t === 'Content') return v.v === null ? pv(to, '') : 'uri' in v.v ? pv(to, v.v.uri) : null;
      const s = text();
      return s === null ? null : pv(to, s);
    }
    case 'BinaryString': {
      // Studio 0.751 stores tags as shared strings; the bytes are the same.
      if (v.t === 'SharedString') return pv(to, v.v);
      const s = text();
      return s === null ? null : pv(to, toBase64(utf8(s)));
    }
    case 'Content': return v.t === 'ContentId' || v.t === 'string' ? pv(to, v.v ? { uri: v.v } : null) : null;
    case 'float': case 'double': case 'int':
      return v.t === 'float' || v.t === 'double' || v.t === 'int' || v.t === 'token' ? pv(to, to === 'int' ? Math.trunc(v.v) : v.v) : v.t === 'int64' ? pv(to, Number(v.v)) : null;
    case 'token': case 'BrickColor': return v.t === 'int' || v.t === 'token' || v.t === 'BrickColor' ? pv(to, v.v) : null;
    case 'int64': case 'SecurityCapabilities':
      return v.t === 'int' || v.t === 'token' ? pv(to, String(v.v)) : v.t === 'int64' || v.t === 'SecurityCapabilities' ? pv(to, v.v) : null;
    case 'Color3uint8': return v.t === 'Color3' ? pv(to, v.v.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255)) as [number, number, number]) : null;
    case 'Color3': return v.t === 'Color3uint8' ? pv(to, v.v.map((x) => x / 255) as [number, number, number]) : null;
    case 'CFrame': return v.t === 'OptionalCFrame' && v.v ? pv(to, v.v) : null;
    case 'OptionalCFrame': return v.t === 'CFrame' ? pv(to, v.v) : null;
    case 'NetAssetRef': case 'SharedString': return v.t === 'SharedString' || v.t === 'NetAssetRef' ? pv(to, v.v) : null;
    default: return null;
  }
}

/** Carries an old property's value to the property that replaced it. Null when StudioR has no rule for it. */
function migrate(from: string, to: string, v: PropValue): PropValue | null {
  if (to === 'Color' && (v.t === 'BrickColor' || v.t === 'int')) { const c = brickColorByNumber(v.v); return pv('Color3uint8', [c[2], c[3], c[4]]); }
  if (from === 'Font' && v.t === 'token') { const f = LEGACY_FONTS[v.v]; return f ? pv('Font', { family: f[0], weight: f[1], style: f[2], cached: '' }) : null; }
  if (v.t === 'ContentId') return pv('Content', v.v ? { uri: v.v } : null);
  if (v.t === 'int64' && to.endsWith('Content')) return pv('Content', v.v !== '0' && v.v !== '-1' ? { uri: 'rbxassetid://' + v.v } : null);
  if (from === 'IgnoreGuiInset' && v.t === 'bool') return pv('token', v.v ? 1 : 2);
  return null;
}

const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };

/** Turns raw items into nodes. Nothing is dropped without an entry in report.losses. */
export function itemsToGroups(file: RawFile, newId: () => string): { groups: Node[][]; report: ImportReport } {
  const report: ImportReport = { format: file.format, instances: 0, unknownClasses: {}, unknownProperties: {}, losses: [], notes: [...file.notes] };
  const ids = new Map<string, string>();
  const assign = (i: RawItem) => { ids.set(i.ref, newId()); i.children.forEach(assign); };
  file.items.forEach(assign);

  const build = (item: RawItem, parent: string | null, out: Node[]) => {
    report.instances++;
    if (!classExists(item.cls)) bump(report.unknownClasses, item.cls);
    const id = ids.get(item.ref)!;
    const props: Props = {};
    let attrs: Props = {};
    let tags: string[] = [];
    let name = item.cls;
    for (const [fileName, value] of Object.entries(item.props)) {
      if (fileName === 'Name') {
        const s = coerce(value, 'string');
        if (s?.t === 'string') name = s.v; else report.losses.push(`${item.cls}: a name that is not valid text`);
        continue;
      }
      if (fileName === 'AttributesSerialize' || fileName === 'Tags') {
        const b = coerce(value, 'BinaryString');
        if (b?.t === 'BinaryString') {
          try {
            if (fileName === 'Tags') tags = decodeTags(b.v); else attrs = decodeAttributes(b.v);
          } catch (e) {
            props[fileName] = b;
            report.notes.push(`${name}: ${fileName === 'Tags' ? 'tags' : 'attributes'} kept as they were but cannot be edited (${(e as Error).message})`);
          }
          continue;
        }
      }
      let v = value;
      if (v.t === 'Ref' && v.v !== null) {
        const target = ids.get(v.v);
        if (!target) report.notes.push(`${name}.${fileName} pointed at an instance that is not in the file`);
        v = pv('Ref', target ?? null);
      } else if (v.t === 'Content' && v.v && 'ref' in v.v) {
        const target = ids.get(v.v.ref);
        v = pv('Content', target ? { ref: target } : null);
      }
      const info = propInfo(item.cls, fileName);
      if (!info) {
        if (classExists(item.cls)) bump(report.unknownProperties, `${item.cls}.${fileName}`);
        props[fileName] = v;
        continue;
      }
      if (info.migratesTo) {
        const target = propInfo(item.cls, info.migratesTo);
        const typed = coerce(v, info.fileType) ?? v;
        const moved = target ? migrate(info.name, target.name, typed) : null;
        if (target && moved) {
          // The newer property wins when a file carries both.
          if (!(target.fileName in item.props) && !(target.name in item.props)) props[target.name] = moved;
          continue;
        }
        props[info.name] = typed;
        continue;
      }
      const typed = coerce(v, info.fileType);
      if (!typed) report.notes.push(`${name}.${info.name} holds ${v.t} where ${info.fileType} was expected; kept as it was`);
      props[info.name] = typed ?? v;
    }
    out.push({ id, cls: item.cls, name, parent, children: item.children.map((c) => ids.get(c.ref)!), props, attrs, tags });
    item.children.forEach((c) => build(c, id, out));
  };
  const groups = file.items.map((i) => { const out: Node[] = []; build(i, null, out); return out; });
  return { groups, report };
}

export interface ExportItem {
  node: Node;
  /** file property name -> value, Name included, sorted */
  props: [string, PropValue][];
}

/** The properties of a node as a file wants them. */
export function exportItem(node: Node): ExportItem {
  const props: [string, PropValue][] = [['Name', pv('string', node.name)]];
  for (const [key, v] of Object.entries(node.props)) {
    const info = propInfo(node.cls, key);
    props.push([info?.fileName ?? key, v]);
  }
  const attrs = encodeAttributes(node.attrs);
  if (attrs) props.push(['AttributesSerialize', pv('BinaryString', attrs)]);
  if (node.tags.length) props.push(['Tags', pv('BinaryString', encodeTags(node.tags))]);
  props.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { node, props };
}

/** Replaces the document's content with a place file. */
export function loadPlace(doc: SceneDoc, file: RawFile, name: string): ImportReport {
  let next = 1;
  const { groups, report } = itemsToGroups(file, () => 'n' + (next++).toString(36));
  const nodes: Node[] = [{ id: ROOT, cls: 'DataModel', name: 'game', parent: null, children: groups.map((g) => g[0]!.id), props: {}, attrs: {}, tags: [] }];
  for (const g of groups) { nodes.push({ ...g[0]!, parent: ROOT }, ...g.slice(1)); }
  doc.load({ format: 'studior-project', version: 1, meta: { name, fileMeta: file.meta, createdAt: Date.now() }, next, nodes });
  return report;
}

/** Adds a model file's instances under a parent, as one undo step. */
export function insertModel(doc: SceneDoc, file: RawFile, parent: string): { ids: string[]; report: ImportReport } {
  let k = 0;
  const { groups, report } = itemsToGroups(file, () => 'import' + k++);
  // Separate groups may refer to each other, so they are pasted together.
  const ids = doc.transact('Import model', () => doc.paste(groups, parent));
  return { ids, report };
}
