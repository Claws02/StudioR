// Attribute and tag blobs, after rbx-dom docs/attributes.md.
import { ByteReader, ByteWriter, fromBase64, fromUtf8, toBase64, tryUtf8 } from '@/shared/bytes';
import { type CFrameArray, type PropValue, type Props, pv } from '../values/types';
import { ROTATIONS, rotationId } from './rotations';

export class UnsupportedAttribute extends Error {}

export function decodeAttributes(b64: string): Props {
  const out: Props = {};
  const bytes = fromBase64(b64);
  if (!bytes.length) return out;
  const r = new ByteReader(bytes);
  const n = r.u32();
  for (let i = 0; i < n; i++) {
    const name = fromUtf8(r.blob());
    const type = r.u8();
    out[name] = readValue(r, type);
  }
  return out;
}

function readValue(r: ByteReader, type: number): PropValue {
  switch (type) {
    case 0x02: {
      const b = r.blob();
      const s = tryUtf8(b);
      return s === null ? pv('BinaryString', toBase64(b)) : pv('string', s);
    }
    case 0x03: return pv('bool', r.u8() !== 0);
    case 0x04: return pv('int', r.i32());
    case 0x05: return pv('float', r.f32());
    case 0x06: return pv('double', r.f64());
    case 0x09: return pv('UDim', [r.f32(), r.i32()]);
    case 0x0a: return pv('UDim2', [r.f32(), r.i32(), r.f32(), r.i32()]);
    case 0x0e: return pv('BrickColor', r.u32());
    case 0x0f: return pv('Color3', [r.f32(), r.f32(), r.f32()]);
    case 0x10: return pv('Vector2', [r.f32(), r.f32()]);
    case 0x11: return pv('Vector3', [r.f32(), r.f32(), r.f32()]);
    case 0x14: {
      const p = [r.f32(), r.f32(), r.f32()];
      const id = r.u8();
      const rot = id === 0 ? Array.from({ length: 9 }, () => r.f32()) : ROTATIONS.get(id);
      if (!rot) throw new UnsupportedAttribute(`rotation id ${id}`);
      return pv('CFrame', [...p, ...rot] as CFrameArray);
    }
    case 0x15: {
      const enumName = fromUtf8(r.blob());
      return pv('EnumItem', { enum: enumName, value: r.u32() });
    }
    case 0x17: {
      const k = r.u32();
      return pv('NumberSequence', Array.from({ length: k }, () => { const e = r.f32(), t = r.f32(), v = r.f32(); return [t, v, e] as [number, number, number]; }));
    }
    case 0x19: {
      const k = r.u32();
      return pv('ColorSequence', Array.from({ length: k }, () => { const e = r.f32(), t = r.f32(); return [t, r.f32(), r.f32(), r.f32(), e] as [number, number, number, number, number]; }));
    }
    case 0x1b: return pv('NumberRange', [r.f32(), r.f32()]);
    case 0x1c: return pv('Rect', [r.f32(), r.f32(), r.f32(), r.f32()]);
    case 0x21: {
      const weight = r.u16(), style = r.u8();
      const family = fromUtf8(r.blob()), cached = fromUtf8(r.blob());
      return pv('Font', { weight, style: style === 1 ? 'Italic' : 'Normal', family, cached });
    }
    default: throw new UnsupportedAttribute(`type 0x${type.toString(16)}`);
  }
}

export const ATTRIBUTE_TYPES = ['string', 'bool', 'double', 'Vector3', 'Color3', 'BrickColor', 'UDim', 'UDim2', 'Vector2', 'CFrame', 'NumberRange', 'NumberSequence', 'ColorSequence', 'Rect', 'Font'] as const;

export function encodeAttributes(attrs: Props): string {
  const names = Object.keys(attrs).sort();
  if (!names.length) return '';
  const w = new ByteWriter().u32(names.length);
  for (const name of names) {
    w.str(name);
    writeValue(w, attrs[name]!);
  }
  return toBase64(w.done());
}

function writeValue(w: ByteWriter, p: PropValue) {
  switch (p.t) {
    case 'string': w.u8(2).str(p.v); break;
    case 'BinaryString': w.u8(2).str(fromBase64(p.v)); break;
    case 'bool': w.u8(3).u8(p.v ? 1 : 0); break;
    case 'int': w.u8(4).u32(p.v); break;
    case 'float': w.u8(5).f32(p.v); break;
    case 'double': w.u8(6).f64(p.v); break;
    case 'UDim': w.u8(9).f32(p.v[0]).u32(p.v[1]); break;
    case 'UDim2': w.u8(0x0a).f32(p.v[0]).u32(p.v[1]).f32(p.v[2]).u32(p.v[3]); break;
    case 'BrickColor': w.u8(0x0e).u32(p.v); break;
    case 'Color3': w.u8(0x0f); p.v.forEach((x) => w.f32(x)); break;
    case 'Vector2': w.u8(0x10); p.v.forEach((x) => w.f32(x)); break;
    case 'Vector3': w.u8(0x11); p.v.forEach((x) => w.f32(x)); break;
    case 'CFrame': {
      w.u8(0x14).f32(p.v[0]).f32(p.v[1]).f32(p.v[2]);
      const id = rotationId(p.v);
      w.u8(id);
      if (!id) for (let i = 3; i < 12; i++) w.f32(p.v[i]!);
      break;
    }
    case 'EnumItem': w.u8(0x15).str(p.v.enum).u32(p.v.value); break;
    case 'NumberSequence': w.u8(0x17).u32(p.v.length); p.v.forEach(([t, v, e]) => w.f32(e).f32(t).f32(v)); break;
    case 'ColorSequence': w.u8(0x19).u32(p.v.length); p.v.forEach(([t, r, g, b, e]) => w.f32(e).f32(t).f32(r).f32(g).f32(b)); break;
    case 'NumberRange': w.u8(0x1b).f32(p.v[0]).f32(p.v[1]); break;
    case 'Rect': w.u8(0x1c); p.v.forEach((x) => w.f32(x)); break;
    case 'Font': w.u8(0x21).u16(p.v.weight).u8(p.v.style === 'Italic' ? 1 : 0).str(p.v.family).str(p.v.cached); break;
    default: throw new UnsupportedAttribute(`${p.t} cannot be an attribute`);
  }
}

export const decodeTags = (b64: string) => fromUtf8(fromBase64(b64)).split('\0').filter(Boolean);
export const encodeTags = (tags: readonly string[]) => toBase64(new TextEncoder().encode(tags.join('\0')));
