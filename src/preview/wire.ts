import { enumItems, propInfo } from '@/scene/reflection';
import { type CFrameArray, clampByte, type PropValue, pv, type Vec3 } from '@/scene/values/types';

/** A value as it crosses between a Luau VM and the page: a type letter, then its numbers. */
export type Wire = [string, ...unknown[]];

const num = (n: number): Wire => (Number.isFinite(n) ? ['n', n] : ['n', Number.isNaN(n) ? 'nan' : n > 0 ? 'inf' : '-inf']);

/** Turns a stored property into what a script sees. Null for values no script can read. */
export function toWire(p: PropValue, enumName?: string): Wire | null {
  switch (p.t) {
    case 'string': case 'ContentId': case 'ProtectedString': return ['s', p.v];
    case 'bool': return ['b', p.v];
    case 'int': case 'float': case 'double': return num(p.v);
    case 'int64': return num(Number(p.v));
    case 'UDim': return ['ud', ...p.v];
    case 'UDim2': return ['u2', ...p.v];
    case 'BrickColor': return ['bc', p.v];
    case 'Color3': return ['c3', ...p.v];
    case 'Color3uint8': return ['c3', ...p.v.map((x) => x / 255)];
    case 'Vector2': return ['v2', ...p.v];
    case 'Vector3': return ['v3', ...p.v];
    case 'CFrame': return ['cf', ...p.v];
    case 'OptionalCFrame': return p.v ? ['cf', ...p.v] : null;
    case 'token': return enumName ? ['e', enumName, p.v] : null;
    case 'EnumItem': return ['e', p.v.enum, p.v.value];
    case 'Ref': return p.v ? ['i', p.v] : null;
    case 'NumberSequence': return ['ns', p.v];
    case 'ColorSequence': return ['cs', p.v];
    case 'NumberRange': return ['nr', ...p.v];
    case 'Rect': return ['r', ...p.v];
    case 'PhysicalProperties': return p.v ? ['pp', ...p.v] : null;
    case 'Font': return ['f', p.v.family, p.v.weight, p.v.style];
    case 'Content': return ['ct', p.v && 'uri' in p.v ? p.v.uri : ''];
    default: return null;
  }
}

const n = (x: unknown) => (typeof x === 'number' ? x : x === 'inf' ? Infinity : x === '-inf' ? -Infinity : NaN);

/** The other way: a script's value as the property type that class stores. */
export function fromWire(w: Wire, cls: string, prop: string): PropValue | null {
  const info = propInfo(cls, prop);
  const t = info?.fileType;
  const a = w.slice(1);
  switch (w[0]) {
    case 'n': return t === 'int64' ? pv('int64', String(Math.trunc(n(a[0])))) : pv(t === 'int' || t === 'double' ? t : 'float', n(a[0]));
    case 's': return pv(t === 'ContentId' || t === 'ProtectedString' ? t : 'string', a[0] as string);
    case 'b': return pv('bool', a[0] as boolean);
    case 'v3': return pv('Vector3', a as Vec3);
    case 'cf': return t === 'OptionalCFrame' ? pv('OptionalCFrame', a as CFrameArray) : pv('CFrame', a as CFrameArray);
    case 'c3': return t === 'Color3uint8' ? pv('Color3uint8', (a as Vec3).map((x) => clampByte(x * 255)) as Vec3) : pv('Color3', a as Vec3);
    case 'v2': return pv('Vector2', a as [number, number]);
    case 'ud': return pv('UDim', a as [number, number]);
    case 'u2': return pv('UDim2', a as [number, number, number, number]);
    case 'e': return pv('token', a[1] as number);
    case 'i': return pv('Ref', a[0] as string);
    case 'bc': return pv('BrickColor', a[0] as number);
    case 'nr': return pv('NumberRange', a as [number, number]);
    case 'r': return pv('Rect', a as [number, number, number, number]);
    case 'ns': return pv('NumberSequence', a[0] as Vec3[]);
    case 'cs': return pv('ColorSequence', (a[0] as number[][]).map((k) => [k[0]!, k[1]!, k[2]!, k[3]!, 0]));
    case 'f': return pv('Font', { family: a[0] as string, weight: a[1] as number, style: a[2] as 'Normal' | 'Italic', cached: '' });
    case 'pp': return pv('PhysicalProperties', [...(a as number[]), 1].slice(0, 6) as [number, number, number, number, number, number]);
    case 'ct': return pv('Content', a[0] ? { uri: a[0] as string } : null);
    default: return null;
  }
}

export const enumValue = (name: string, item: string) => enumItems(name)[item];
