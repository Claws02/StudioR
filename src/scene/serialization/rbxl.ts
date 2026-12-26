// Roblox's binary place and model format, after rbx-dom docs/binary.md.
import { decompress as zstd } from 'fzstd';
import { ByteReader, ByteWriter, fromBase64, fromUtf8, toBase64, tryUtf8, utf8 } from '@/shared/bytes';
import { md5 } from '@/shared/md5';
import { type Node, type SceneDoc } from '../doc';
import { defaultOrZero, isService, propInfo } from '../reflection';
import { type CFrameArray, IDENTITY, type PropValue, type ValueType, type Vec3, pv, zeroValue } from '../values/types';
import { coerce, exportItem, type RawFile, type RawItem } from './items';
import { lz4Decode, lz4Encode } from './lz4';
import { ROTATIONS, rotationId } from './rotations';

const MAGIC = new Uint8Array([0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a]);
export const isBinary = (b: Uint8Array) => MAGIC.every((x, i) => b[i] === x);
const MAX_CHUNK = 512 * 1024 * 1024;

const T = {
  String: 0x01, Bool: 0x02, Int32: 0x03, Float32: 0x04, Float64: 0x05, UDim: 0x06, UDim2: 0x07, Ray: 0x08, Faces: 0x09, Axes: 0x0a, BrickColor: 0x0b,
  Color3: 0x0c, Vector2: 0x0d, Vector3: 0x0e, CFrame: 0x10, Enum: 0x12, Ref: 0x13, Vector3int16: 0x14, NumberSequence: 0x15, ColorSequence: 0x16,
  NumberRange: 0x17, Rect: 0x18, PhysicalProperties: 0x19, Color3uint8: 0x1a, Int64: 0x1b, SharedString: 0x1c, Bytecode: 0x1d, OptionalCFrame: 0x1e,
  UniqueId: 0x1f, Font: 0x20, SecurityCapabilities: 0x21, Content: 0x22, AssetContentMap: 0x23,
} as const;

const TYPE_ID: Partial<Record<ValueType, number>> = {
  string: T.String, ProtectedString: T.String, BinaryString: T.String, ContentId: T.String, bool: T.Bool, int: T.Int32, float: T.Float32, double: T.Float64,
  UDim: T.UDim, UDim2: T.UDim2, Ray: T.Ray, Faces: T.Faces, Axes: T.Axes, BrickColor: T.BrickColor, Color3: T.Color3, Vector2: T.Vector2, Vector3: T.Vector3,
  CFrame: T.CFrame, token: T.Enum, Ref: T.Ref, Vector3int16: T.Vector3int16, NumberSequence: T.NumberSequence, ColorSequence: T.ColorSequence, NumberRange: T.NumberRange,
  Rect: T.Rect, PhysicalProperties: T.PhysicalProperties, Color3uint8: T.Color3uint8, int64: T.Int64, SharedString: T.SharedString, NetAssetRef: T.SharedString,
  OptionalCFrame: T.OptionalCFrame, UniqueId: T.UniqueId, Font: T.Font, SecurityCapabilities: T.SecurityCapabilities, Content: T.Content, AssetContentMap: T.AssetContentMap,
};

// ---------------------------------------------------------------- columns
const conv = new DataView(new ArrayBuffer(8));
const untransform = (x: number) => (x >>> 1) ^ -(x & 1);
const transform = (x: number) => ((x << 1) ^ (x >> 31)) >>> 0;

function readCols(r: ByteReader, n: number): Uint32Array {
  const b = r.bytes(n * 4), out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = ((b[i]! << 24) | (b[n + i]! << 16) | (b[2 * n + i]! << 8) | b[3 * n + i]!) >>> 0;
  return out;
}
const readI32 = (r: ByteReader, n: number) => Array.from(readCols(r, n), untransform);
function readF32(r: ByteReader, n: number): number[] {
  return Array.from(readCols(r, n), (x) => { conv.setUint32(0, ((x >>> 1) | (x << 31)) >>> 0); return conv.getFloat32(0); });
}
function readI64(r: ByteReader, n: number): string[] {
  const b = r.bytes(n * 8), out: string[] = [];
  for (let i = 0; i < n; i++) {
    let v = 0n;
    for (let k = 0; k < 8; k++) v = (v << 8n) | BigInt(b[k * n + i]!);
    out.push(String(BigInt.asIntN(64, (v >> 1n) ^ -(v & 1n))));
  }
  return out;
}
function readRefs(r: ByteReader, n: number): number[] {
  let acc = 0;
  return readI32(r, n).map((d) => (acc = (acc + d) | 0));
}
function writeCols(w: ByteWriter, v: ArrayLike<number>) {
  const n = v.length, b = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { const x = v[i]!; b[i] = x >>> 24; b[n + i] = (x >>> 16) & 255; b[2 * n + i] = (x >>> 8) & 255; b[3 * n + i] = x & 255; }
  w.bytes(b);
}
const writeI32 = (w: ByteWriter, v: number[]) => writeCols(w, v.map(transform));
const writeF32 = (w: ByteWriter, v: number[]) => writeCols(w, v.map((x) => { conv.setFloat32(0, x); const u = conv.getUint32(0); return ((u << 1) | (u >>> 31)) >>> 0; }));
function writeI64(w: ByteWriter, v: string[]) {
  const n = v.length, b = new Uint8Array(n * 8);
  v.forEach((s, i) => {
    const x = BigInt.asIntN(64, BigInt(s));
    let u = BigInt.asUintN(64, (x << 1n) ^ (x >> 63n));
    for (let k = 7; k >= 0; k--) { b[k * n + i] = Number(u & 255n); u >>= 8n; }
  });
  w.bytes(b);
}
function writeRefs(w: ByteWriter, v: number[]) {
  let prev = 0;
  writeI32(w, v.map((x) => { const d = (x - prev) | 0; prev = x; return d; }));
}

// ---------------------------------------------------------------- reading
export function readRbxl(buf: Uint8Array): RawFile {
  if (!isBinary(buf)) throw new Error('This is not a Roblox binary file');
  const r = new ByteReader(buf);
  r.pos = 14;
  const version = r.u16();
  if (version !== 0) throw new Error(`This binary file is version ${version}; StudioR reads version 0`);
  r.i32(); r.i32(); r.bytes(8);
  const file: RawFile = { format: 'rbxl', meta: {}, items: [], notes: [] };
  const shared: string[] = [];
  const classes = new Map<number, { name: string; items: RawItem[] }>();
  const byRef = new Map<number, RawItem>();
  let ended = false;
  while (!ended) {
    const name = fromUtf8(r.bytes(4)).replace(/\0+$/, '');
    const packed = r.u32(), size = r.u32();
    r.bytes(4);
    if (size > MAX_CHUNK) throw new Error(`A ${name} chunk claims ${size} bytes`);
    let data: Uint8Array;
    if (packed === 0) data = r.bytes(size);
    else {
      const c = r.bytes(packed);
      const isZstd = c[0] === 0x28 && c[1] === 0xb5 && c[2] === 0x2f && c[3] === 0xfd;
      data = isZstd ? zstd(c, new Uint8Array(size)) : lz4Decode(c, size);
    }
    const d = new ByteReader(data);
    switch (name) {
      case 'META': for (let n = d.u32(); n > 0; n--) { const k = fromUtf8(d.blob()); file.meta[k] = fromUtf8(d.blob()); } break;
      case 'SSTR': { d.u32(); for (let n = d.u32(); n > 0; n--) { d.bytes(16); shared.push(toBase64(d.blob())); } break; }
      case 'INST': {
        const id = d.u32(), cls = fromUtf8(d.blob());
        d.u8();
        const n = d.u32();
        const items = readRefs(d, n).map((ref) => { const it: RawItem = { cls, ref: String(ref), props: {}, children: [] }; byRef.set(ref, it); return it; });
        classes.set(id, { name: cls, items });
        break;
      }
      case 'PROP': {
        const c = classes.get(d.u32());
        if (!c) throw new Error('A property refers to a class that is not in the file');
        const prop = fromUtf8(d.blob());
        if (!d.left) break;
        const type = d.u8();
        try {
          const values = readColumn(d, type, c.items.length, c.name, prop, shared);
          if (!values) file.notes.push(`${c.name}.${prop} uses value type 0x${type.toString(16)}, which StudioR does not know. It was NOT kept.`);
          else c.items.forEach((it, i) => { it.props[prop] = values[i]!; });
        } catch (e) { file.notes.push(`${c.name}.${prop} could not be read (${(e as Error).message}). It was NOT kept.`); }
        break;
      }
      case 'PRNT': {
        d.u8();
        const n = d.u32(), kids = readRefs(d, n), parents = readRefs(d, n);
        kids.forEach((k, i) => {
          const it = byRef.get(k), p = parents[i]!;
          if (!it) return;
          if (p === -1) file.items.push(it);
          else (byRef.get(p)?.children ?? file.items).push(it);
        });
        break;
      }
      case 'END': ended = true; break;
      default: file.notes.push(`Skipped a "${name}" chunk`);
    }
  }
  return file;
}

function readColumn(d: ByteReader, type: number, n: number, cls: string, prop: string, shared: string[]): PropValue[] | null {
  const many = <X>(f: () => X) => Array.from({ length: n }, f);
  switch (type) {
    case T.String: case T.Bytecode: {
      const want = propInfo(cls, prop)?.fileType;
      return many(() => {
        const b = d.blob();
        if (want === 'BinaryString') return pv('BinaryString', toBase64(b));
        const s = tryUtf8(b);
        if (s === null) return pv('BinaryString', toBase64(b));
        return pv(want === 'ProtectedString' || want === 'ContentId' ? want : 'string', s);
      });
    }
    case T.Bool: return many(() => pv('bool', d.u8() !== 0));
    case T.Int32: return readI32(d, n).map((v) => pv('int', v));
    case T.Float32: return readF32(d, n).map((v) => pv('float', v));
    case T.Float64: return many(() => pv('double', d.f64()));
    case T.UDim: { const s = readF32(d, n), o = readI32(d, n); return s.map((x, i) => pv('UDim', [x, o[i]!])); }
    case T.UDim2: { const a = readF32(d, n), b = readF32(d, n), c = readI32(d, n), e = readI32(d, n); return a.map((x, i) => pv('UDim2', [x, c[i]!, b[i]!, e[i]!])); }
    case T.Ray: return many(() => pv('Ray', [d.f32(), d.f32(), d.f32(), d.f32(), d.f32(), d.f32()]));
    case T.Faces: return many(() => pv('Faces', d.u8()));
    case T.Axes: return many(() => pv('Axes', d.u8()));
    case T.BrickColor: return Array.from(readCols(d, n), (v) => pv('BrickColor', v));
    case T.Color3: { const a = readF32(d, n), b = readF32(d, n), c = readF32(d, n); return a.map((x, i) => pv('Color3', [x, b[i]!, c[i]!])); }
    case T.Vector2: { const a = readF32(d, n), b = readF32(d, n); return a.map((x, i) => pv('Vector2', [x, b[i]!])); }
    case T.Vector3: { const a = readF32(d, n), b = readF32(d, n), c = readF32(d, n); return a.map((x, i) => pv('Vector3', [x, b[i]!, c[i]!])); }
    case T.CFrame: return readCFrames(d, n).map((c) => pv('CFrame', c));
    case T.OptionalCFrame: {
      d.u8();
      const c = readCFrames(d, n);
      d.u8();
      return c.map((x) => pv('OptionalCFrame', d.u8() ? x : null));
    }
    case T.Enum: return Array.from(readCols(d, n), (v) => pv('token', v));
    case T.Ref: return readRefs(d, n).map((v) => pv('Ref', v === -1 ? null : String(v)));
    case T.Vector3int16: return many(() => pv('Vector3int16', [d.i16(), d.i16(), d.i16()]));
    case T.NumberSequence: return many(() => pv('NumberSequence', Array.from({ length: d.u32() }, () => [d.f32(), d.f32(), d.f32()] as Vec3)));
    case T.ColorSequence: return many(() => pv('ColorSequence', Array.from({ length: d.u32() }, () => [d.f32(), d.f32(), d.f32(), d.f32(), d.f32()] as [number, number, number, number, number])));
    case T.NumberRange: return many(() => pv('NumberRange', [d.f32(), d.f32()]));
    case T.Rect: { const a = readF32(d, n), b = readF32(d, n), c = readF32(d, n), e = readF32(d, n); return a.map((x, i) => pv('Rect', [x, b[i]!, c[i]!, e[i]!])); }
    case T.PhysicalProperties: return many(() => {
      const f = d.u8();
      if (!(f & 1)) return pv('PhysicalProperties', null);
      return pv('PhysicalProperties', [d.f32(), d.f32(), d.f32(), d.f32(), d.f32(), f & 2 ? d.f32() : 1]);
    });
    case T.Color3uint8: { const a = d.bytes(n), b = d.bytes(n), c = d.bytes(n); return Array.from(a, (x, i) => pv('Color3uint8', [x, b[i]!, c[i]!])); }
    case T.Int64: return readI64(d, n).map((v) => pv('int64', v));
    case T.SecurityCapabilities: return readI64(d, n).map((v) => pv('SecurityCapabilities', v));
    case T.SharedString: { const net = propInfo(cls, prop)?.fileType === 'NetAssetRef'; return Array.from(readCols(d, n), (i) => pv(net ? 'NetAssetRef' : 'SharedString', shared[i] ?? '')); }
    case T.UniqueId: {
      const b = d.bytes(n * 16);
      const hex = (v: bigint | number, len: number) => v.toString(16).padStart(len, '0');
      return Array.from({ length: n }, (_, i) => {
        const at = (k: number) => b[k * n + i]!;
        const index = ((at(0) << 24) | (at(1) << 16) | (at(2) << 8) | at(3)) >>> 0, time = ((at(4) << 24) | (at(5) << 16) | (at(6) << 8) | at(7)) >>> 0;
        let rnd = 0n;
        for (let k = 8; k < 16; k++) rnd = (rnd << 8n) | BigInt(at(k));
        rnd = BigInt.asUintN(64, (rnd >> 1n) | (rnd << 63n));
        return pv('UniqueId', hex(rnd, 16) + hex(time, 8) + hex(index, 8));
      });
    }
    case T.Font: return many(() => { const family = fromUtf8(d.blob()), weight = d.u16(), style = d.u8(), cached = fromUtf8(d.blob()); return pv('Font', { family, weight, style: style === 1 ? 'Italic' : 'Normal', cached }); });
    case T.Content: {
      const kinds = readI32(d, n);
      const uris = Array.from({ length: d.u32() }, () => fromUtf8(d.blob()));
      const refs = readRefs(d, d.u32());
      let u = 0, o = 0;
      return kinds.map((k) => pv('Content', k === 1 ? { uri: uris[u++]! } : k === 2 ? { ref: String(refs[o++]) } : null));
    }
    case T.AssetContentMap: return many(() => {
      const f = d.u8();
      const bundle = f & 1 ? fromUtf8(d.blob()) : undefined;
      const entries: { key: string; data: string }[] = [];
      if (f & 2) for (let k = Number(d.i64()); k > 0; k--) entries.push({ key: fromUtf8(d.blob()), data: toBase64(d.blob()) });
      return pv('AssetContentMap', bundle !== undefined ? { bundle, entries } : { entries });
    });
    default: return null;
  }
}

function readCFrames(d: ByteReader, n: number): CFrameArray[] {
  const rots = Array.from({ length: n }, () => {
    const id = d.u8();
    if (id === 0) return Array.from({ length: 9 }, () => d.f32());
    const r = ROTATIONS.get(id);
    if (!r) throw new Error(`unknown rotation id ${id}`);
    return r;
  });
  const x = readF32(d, n), y = readF32(d, n), z = readF32(d, n);
  return rots.map((r, i) => [x[i]!, y[i]!, z[i]!, ...r] as CFrameArray);
}

// ---------------------------------------------------------------- writing
export interface WriteReport { losses: string[] }

/** Writes instances (and everything under them) in the binary format. */
export function writeRbxl(doc: SceneDoc, tops: string[], fileMeta: Record<string, string> = {}, report: WriteReport = { losses: [] }): Uint8Array {
  const nodes: Node[] = [];
  for (const t of tops) for (const n of doc.walk(t)) nodes.push(n);
  const refOf = new Map(nodes.map((n, i) => [n.id, i]));
  const byClass = new Map<string, Node[]>();
  for (const n of nodes) { const a = byClass.get(n.cls); if (a) a.push(n); else byClass.set(n.cls, [n]); }
  const classes = [...byClass.keys()].sort();

  const out = new ByteWriter().bytes(MAGIC).u16(0).u32(classes.length).u32(nodes.length).bytes(new Uint8Array(8));
  const chunk = (name: string, data: Uint8Array, pack = true) => {
    const c = pack ? lz4Encode(data) : data;
    const use = pack && c.length < data.length;
    out.bytes(utf8(name.padEnd(4, '\0'))).u32(use ? c.length : 0).u32(data.length).u32(0).bytes(use ? c : data);
  };

  const meta = Object.entries(fileMeta);
  if (meta.length) { const w = new ByteWriter().u32(meta.length); for (const [k, v] of meta) w.str(k).str(v); chunk('META', w.done()); }

  // Columns are worked out first, because the shared strings they use must come before them in the file.
  const shared = new Map<string, number>();
  const sharedIndex = (b64: string) => { let i = shared.get(b64); if (i === undefined) { i = shared.size; shared.set(b64, i); } return i; };
  const propChunks: Uint8Array[] = [];
  classes.forEach((cls, ci) => {
    const items = byClass.get(cls)!.map((n) => new Map(exportItem(n).props));
    const names = [...new Set(items.flatMap((m) => [...m.keys()]))].sort();
    for (const name of names) {
      const first = items.find((m) => m.has(name))!.get(name)!;
      const t = first.t;
      const id = TYPE_ID[t];
      if (id === undefined) { report.losses.push(`${cls}.${name} (${t}) cannot be written to the binary format. Export as .rbxlx to keep it.`); continue; }
      const info = propInfo(cls, name);
      const fill = name === 'AttributesSerialize' || name === 'Tags' ? zeroValue('BinaryString') : info ? defaultOrZero(cls, info.name, t) : zeroValue(t);
      const values = items.map((m) => {
        const v = m.get(name);
        if (!v) return fill;
        if (v.t === t || TYPE_ID[v.t] === id) return v;
        const c = coerce(v, t);
        if (!c) report.losses.push(`${cls}.${name}: one value was ${v.t} where the others are ${t}`);
        return c ?? fill;
      });
      const w = new ByteWriter().u32(ci).str(name).u8(id);
      writeColumn(w, id, values, refOf, sharedIndex);
      propChunks.push(w.done());
    }
  });

  if (shared.size) {
    const w = new ByteWriter().u32(0).u32(shared.size);
    for (const s of shared.keys()) { const b = fromBase64(s); w.bytes(md5(b)).str(b); }
    chunk('SSTR', w.done());
  }
  classes.forEach((cls, ci) => {
    const items = byClass.get(cls)!;
    const svc = isService(cls);
    const w = new ByteWriter().u32(ci).str(cls).u8(svc ? 1 : 0).u32(items.length);
    writeRefs(w, items.map((n) => refOf.get(n.id)!));
    if (svc) items.forEach(() => w.u8(1));
    chunk('INST', w.done());
  });
  for (const p of propChunks) chunk('PROP', p);

  const kids: number[] = [], parents: number[] = [];
  const post = (n: Node, parent: number) => { const me = refOf.get(n.id)!; for (const c of n.children) post(doc.need(c), me); kids.push(me); parents.push(parent); };
  for (const t of tops) post(doc.need(t), -1);
  const w = new ByteWriter().u8(0).u32(nodes.length);
  writeRefs(w, kids);
  writeRefs(w, parents);
  chunk('PRNT', w.done());
  chunk('END', utf8('</roblox>'), false);
  return out.done();
}

const col = (v: PropValue[], i: number) => v.map((p) => (p.v as number[])[i]!);

function writeColumn(w: ByteWriter, id: number, v: PropValue[], refOf: Map<string, number>, shared: (s: string) => number) {
  switch (id) {
    case T.String: v.forEach((p) => (p.t === 'BinaryString' ? w.str(fromBase64(p.v)) : w.str(p.v as string))); break;
    case T.Bool: v.forEach((p) => w.u8(p.v ? 1 : 0)); break;
    case T.Int32: writeI32(w, v.map((p) => p.v as number)); break;
    case T.Float32: writeF32(w, v.map((p) => p.v as number)); break;
    case T.Float64: v.forEach((p) => w.f64(p.v as number)); break;
    case T.UDim: writeF32(w, col(v, 0)); writeI32(w, col(v, 1)); break;
    case T.UDim2: writeF32(w, col(v, 0)); writeF32(w, col(v, 2)); writeI32(w, col(v, 1)); writeI32(w, col(v, 3)); break;
    case T.Ray: v.forEach((p) => (p.v as number[]).forEach((x) => w.f32(x))); break;
    case T.Faces: case T.Axes: v.forEach((p) => w.u8(p.v as number)); break;
    case T.BrickColor: case T.Enum: writeCols(w, v.map((p) => p.v as number)); break;
    case T.Color3: case T.Vector3: for (let i = 0; i < 3; i++) writeF32(w, col(v, i)); break;
    case T.Vector2: for (let i = 0; i < 2; i++) writeF32(w, col(v, i)); break;
    case T.Rect: for (let i = 0; i < 4; i++) writeF32(w, col(v, i)); break;
    case T.CFrame: writeCFrames(w, v.map((p) => p.v as CFrameArray)); break;
    case T.OptionalCFrame: w.u8(T.CFrame); writeCFrames(w, v.map((p) => (p.v as CFrameArray | null) ?? IDENTITY)); w.u8(T.Bool); v.forEach((p) => w.u8(p.v ? 1 : 0)); break;
    case T.Ref: writeRefs(w, v.map((p) => (p.v ? (refOf.get(p.v as string) ?? -1) : -1))); break;
    case T.Vector3int16: v.forEach((p) => (p.v as number[]).forEach((x) => w.i16(x))); break;
    case T.NumberSequence: case T.ColorSequence: v.forEach((p) => { const k = p.v as number[][]; w.u32(k.length); k.forEach((q) => q.forEach((x) => w.f32(x))); }); break;
    case T.NumberRange: v.forEach((p) => (p.v as number[]).forEach((x) => w.f32(x))); break;
    case T.PhysicalProperties: v.forEach((p) => { const q = p.v as number[] | null; if (!q) w.u8(2); else { w.u8(3); q.forEach((x) => w.f32(x)); } }); break;
    case T.Color3uint8: for (let i = 0; i < 3; i++) col(v, i).forEach((x) => w.u8(x)); break;
    case T.Int64: case T.SecurityCapabilities: writeI64(w, v.map((p) => p.v as string)); break;
    case T.SharedString: writeCols(w, v.map((p) => shared(p.v as string))); break;
    case T.UniqueId: {
      const n = v.length, b = new Uint8Array(n * 16);
      v.forEach((p, i) => {
        const s = p.v as string;
        let rnd = BigInt('0x' + s.slice(0, 16));
        rnd = BigInt.asUintN(64, (rnd << 1n) | (rnd >> 63n));
        const h = s.slice(24, 32) + s.slice(16, 24) + rnd.toString(16).padStart(16, '0');
        for (let k = 0; k < 16; k++) b[k * n + i] = parseInt(h.slice(k * 2, k * 2 + 2), 16);
      });
      w.bytes(b);
      break;
    }
    case T.Font: v.forEach((p) => { if (p.t === 'Font') w.str(p.v.family).u16(p.v.weight).u8(p.v.style === 'Italic' ? 1 : 0).str(p.v.cached); }); break;
    case T.Content: {
      const kinds: number[] = [], uris: string[] = [], refs: number[] = [];
      for (const p of v) {
        const c = p.t === 'Content' ? p.v : null;
        const ref = c && 'ref' in c ? refOf.get(c.ref) : undefined;
        if (c && 'uri' in c) { kinds.push(1); uris.push(c.uri); } else if (ref !== undefined) { kinds.push(2); refs.push(ref); } else kinds.push(0);
      }
      writeI32(w, kinds);
      w.u32(uris.length);
      uris.forEach((u) => w.str(u));
      w.u32(refs.length);
      writeRefs(w, refs);
      w.u32(0);
      break;
    }
    case T.AssetContentMap: v.forEach((p) => {
      if (p.t !== 'AssetContentMap') return;
      const { bundle, entries } = p.v;
      if (bundle !== undefined && !entries.length) { w.u8(1).str(bundle); return; }
      w.u8(2).i64(BigInt(entries.length));
      entries.forEach((e) => w.str(e.key).str(fromBase64(e.data)));
    }); break;
  }
}

function writeCFrames(w: ByteWriter, v: readonly CFrameArray[]) {
  for (const c of v) {
    const id = rotationId(c);
    w.u8(id);
    if (!id) for (let i = 3; i < 12; i++) w.f32(c[i]!);
  }
  for (let k = 0; k < 3; k++) writeF32(w, v.map((c) => c[k]!));
}
