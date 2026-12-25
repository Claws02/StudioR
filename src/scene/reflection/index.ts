import raw from './data.json';
import { type PropValue, type ValueMap, type ValueType, pv, zeroValue } from '../values/types';

type Row = [type: string, kind: 's' | 'n' | 'as' | 'm' | 'a', extra?: string | string[] | 0, flags?: string];
interface RawClass { s: string | 0; f: string; p: Record<string, Row>; d: Record<string, unknown> }
interface RawData { version: string; source: string; classes: Record<string, RawClass>; enums: Record<string, Record<string, number>> }

const data = raw as unknown as RawData;
export const REFLECTION_VERSION = data.version;

export interface PropInfo {
  /** Name scripts and the Properties panel use. */
  name: string;
  /** Name written to files. */
  fileName: string;
  /** Type a script sees. */
  type: ValueType;
  /** Type written to files (Color is a Color3 in scripts and a Color3uint8 in files). */
  fileType: ValueType;
  /** Enum name when the type is a token. */
  enumName?: string;
  serializes: boolean;
  readOnly: boolean;
  hidden: boolean;
  deprecated: boolean;
  scriptable: boolean;
  /** Property that replaced this one. */
  migratesTo?: string;
  owner: string;
}

const enumRow = (t: string): [ValueType, string | undefined] =>
  t.startsWith('token:') ? ['token', t.slice(6)] : t === 'Tags' || t === 'Attributes' ? ['BinaryString', undefined] : [t as ValueType, undefined];

export const classExists = (c: string) => c in data.classes;
export const classNames = () => Object.keys(data.classes);
export const superclassOf = (c: string) => data.classes[c]?.s || null;
export const isService = (c: string) => data.classes[c]?.f.includes('s') ?? false;
export const isCreatable = (c: string) => classExists(c) && !data.classes[c]!.f.includes('c');
export const isDeprecated = (c: string) => data.classes[c]?.f.includes('d') ?? false;

const isaCache = new Map<string, Set<string>>();
export function ancestry(c: string): Set<string> {
  let s = isaCache.get(c);
  if (!s) {
    s = new Set();
    for (let x: string | null = c; x; x = superclassOf(x)) s.add(x);
    s.add('Instance');
    isaCache.set(c, s);
  }
  return s;
}
export const isA = (c: string, base: string) => ancestry(c).has(base);

const infoCache = new Map<string, PropInfo | null>();
/** Finds a property by any name it has had (script name, file name or alias). */
export function propInfo(cls: string, name: string): PropInfo | null {
  const key = cls + '\0' + name;
  const hit = infoCache.get(key);
  if (hit !== undefined) return hit;
  let out: PropInfo | null = null;
  for (let c: string | null = cls; c; c = superclassOf(c)) {
    const row = data.classes[c]?.p[name];
    if (!row) continue;
    const [t, kind, extra, flags = ''] = row;
    if (kind === 'a') { out = propInfo(cls, extra as string); break; }
    const [type, enumName] = enumRow(t);
    let fileName = name, fileType = type;
    if (kind === 'as') {
      fileName = extra as string;
      const alias = findRow(cls, fileName);
      if (alias) fileType = enumRow(alias[0])[0];
    }
    const migrate = kind === 'm' ? (Array.isArray(extra) ? extra[0] : (extra as string)) : undefined;
    out = {
      name, fileName, type, fileType, serializes: kind === 's' || kind === 'as', readOnly: flags.includes('r'), hidden: flags.includes('h'),
      deprecated: flags.includes('d'), scriptable: !flags.includes('x'), owner: c,
      ...(enumName ? { enumName } : {}), ...(migrate ? { migratesTo: migrate } : {}),
    };
    break;
  }
  infoCache.set(key, out);
  return out;
}
function findRow(cls: string, name: string): Row | null {
  for (let c: string | null = cls; c; c = superclassOf(c)) {
    const r = data.classes[c]?.p[name];
    if (r) return r;
  }
  return null;
}

/** Every property of a class, nearest class first, without aliases. */
export function propsOf(cls: string): PropInfo[] {
  const seen = new Set<string>();
  const out: PropInfo[] = [];
  for (let c: string | null = cls; c; c = superclassOf(c)) {
    for (const [name, row] of Object.entries(data.classes[c]?.p ?? {})) {
      if (seen.has(name) || row[1] === 'a') continue;
      seen.add(name);
      out.push(propInfo(cls, name)!);
    }
  }
  return out;
}

const defaultCache = new Map<string, PropValue | null>();
/** The engine's default for a property, or null when the database has none. */
export function defaultValue(cls: string, name: string): PropValue | null {
  const key = cls + '\0' + name;
  const hit = defaultCache.get(key);
  if (hit !== undefined) return hit;
  let out: PropValue | null = null;
  const info = propInfo(cls, name);
  if (info) {
    for (let c: string | null = cls; c; c = superclassOf(c)) {
      const d = data.classes[c]?.d;
      if (d && info.name in d) {
        let v = d[info.name];
        if (v === 'INF') v = Infinity;
        out = pv(info.fileType, v as ValueMap[ValueType]);
        break;
      }
    }
  }
  defaultCache.set(key, out);
  return out;
}
export const defaultOrZero = (cls: string, name: string, t: ValueType): PropValue => {
  const d = defaultValue(cls, name);
  return d && d.t === t ? d : zeroValue(t);
};

export const enumItems = (name: string) => data.enums[name] ?? {};
export const enumNames = () => Object.keys(data.enums);
export function enumItemName(name: string, value: number): string | null {
  for (const [k, v] of Object.entries(enumItems(name))) if (v === value) return k;
  return null;
}
