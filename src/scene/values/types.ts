import { BRICK_COLORS } from './tables';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
/** x, y, z, then the rotation matrix row by row: R00 R01 R02 R10 R11 R12 R20 R21 R22 */
export type CFrameArray = [number, number, number, number, number, number, number, number, number, number, number, number];

export interface FontValue {
  family: string;
  weight: number;
  style: 'Normal' | 'Italic';
  cached: string;
}

/** Every value type StudioR can hold. Keys follow the element names Roblox uses in RBXLX where one exists. */
export interface ValueMap {
  string: string;
  /** base64 */
  BinaryString: string;
  ProtectedString: string;
  bool: boolean;
  int: number;
  /** decimal text, because 64-bit integers do not fit in a JavaScript number */
  int64: string;
  float: number;
  double: number;
  UDim: Vec2;
  /** X.Scale, X.Offset, Y.Scale, Y.Offset */
  UDim2: [number, number, number, number];
  Ray: [number, number, number, number, number, number];
  Faces: number;
  Axes: number;
  BrickColor: number;
  Color3: Vec3;
  Color3uint8: Vec3;
  Vector2: Vec2;
  Vector3: Vec3;
  CFrame: CFrameArray;
  OptionalCFrame: CFrameArray | null;
  token: number;
  /** An enum value that carries its enum's name. Only attributes use it. */
  EnumItem: { enum: string; value: number };
  /** id of another instance in the same document */
  Ref: string | null;
  Vector3int16: Vec3;
  /** time, value, envelope */
  NumberSequence: Vec3[];
  /** time, r, g, b, envelope */
  ColorSequence: [number, number, number, number, number][];
  NumberRange: Vec2;
  Rect: [number, number, number, number];
  /** null when the part uses its material's defaults */
  PhysicalProperties: [number, number, number, number, number, number] | null;
  /** base64 of the shared bytes, kept inline and de-duplicated when a file is written */
  SharedString: string;
  NetAssetRef: string;
  /** 32 hex digits in the order the XML format uses */
  UniqueId: string;
  Font: FontValue;
  Content: { uri: string } | { ref: string } | null;
  ContentId: string;
  SecurityCapabilities: string;
  AssetContentMap: { bundle?: string; entries: { key: string; data: string }[] };
  /** An XML property StudioR does not understand, kept word for word. */
  RawXml: { tag: string; xml: string };
}

export type ValueType = keyof ValueMap;
export type PropValue = { [K in ValueType]: { t: K; v: ValueMap[K] } }[ValueType];
export type Props = Record<string, PropValue>;

export function pv<K extends ValueType>(t: K, v: ValueMap[K]): PropValue {
  return { t, v } as unknown as PropValue;
}

export function valueEquals(a: PropValue | undefined, b: PropValue | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.t !== b.t) return false;
  return JSON.stringify(a.v) === JSON.stringify(b.v);
}

export const IDENTITY: CFrameArray = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1];

/** The value a type takes when nothing says otherwise. Used to fill binary columns. */
export function zeroValue(t: ValueType): PropValue {
  switch (t) {
    case 'string': case 'BinaryString': case 'ProtectedString': case 'SharedString': case 'NetAssetRef': case 'ContentId':
      return pv(t, '');
    case 'bool': return pv(t, false);
    case 'int': case 'float': case 'double': case 'Faces': case 'Axes': case 'token': return pv(t, 0);
    case 'BrickColor': return pv(t, 194);
    case 'int64': case 'SecurityCapabilities': return pv(t, '0');
    case 'UDim': case 'Vector2': case 'NumberRange': return pv(t, [0, 0]);
    case 'UDim2': case 'Rect': return pv(t, [0, 0, 0, 0]);
    case 'Ray': return pv(t, [0, 0, 0, 0, 0, 0]);
    case 'Color3': case 'Color3uint8': case 'Vector3': case 'Vector3int16': return pv(t, [0, 0, 0]);
    case 'CFrame': return pv(t, [...IDENTITY]);
    case 'OptionalCFrame': case 'Ref': case 'PhysicalProperties': case 'Content': return pv(t, null);
    case 'NumberSequence': return pv(t, [[0, 0, 0], [1, 0, 0]]);
    case 'ColorSequence': return pv(t, [[0, 1, 1, 1, 0], [1, 1, 1, 1, 0]]);
    case 'UniqueId': return pv(t, '0'.repeat(32));
    case 'Font': return pv(t, { family: 'rbxasset://fonts/families/SourceSansPro.json', weight: 400, style: 'Normal', cached: '' });
    case 'AssetContentMap': return pv(t, { entries: [] });
    case 'EnumItem': return pv(t, { enum: 'Material', value: 256 });
    case 'RawXml': return pv(t, { tag: 'string', xml: '' });
  }
}

const byNumber = new Map(BRICK_COLORS.map((c) => [c[1], c]));
export const brickColorByNumber = (n: number) => byNumber.get(n) ?? byNumber.get(194)!;
export const brickColorByName = (name: string) => BRICK_COLORS.find((c) => c[0] === name);
export function nearestBrickColor(rgb: Vec3): number {
  let best = 194, bestD = Infinity;
  for (const [, n, r, g, b] of BRICK_COLORS) {
    const d = (r - rgb[0]) ** 2 + (g - rgb[1]) ** 2 + (b - rgb[2]) ** 2;
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

export const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
export const rgbToHex = (c: Vec3) => '#' + c.map((x) => clampByte(x).toString(16).padStart(2, '0')).join('');
export function hexToRgb(h: string): Vec3 | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
