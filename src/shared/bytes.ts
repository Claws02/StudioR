const enc = new TextEncoder();
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const loose = new TextDecoder('utf-8', { ignoreBOM: true });

export const utf8 = (s: string) => enc.encode(s);
export const fromUtf8 = (b: Uint8Array) => loose.decode(b);
export function tryUtf8(b: Uint8Array): string | null {
  try { return strict.decode(b); } catch { return null; }
}

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const REV = new Uint8Array(256).fill(255);
for (let i = 0; i < 64; i++) REV[A.charCodeAt(i)] = i;

export function toBase64(b: Uint8Array): string {
  const out: string[] = [];
  let line = '';
  for (let i = 0; i < b.length; i += 3) {
    const x = b[i]!, y = b[i + 1], z = b[i + 2];
    line += A[x >> 2]! + A[((x & 3) << 4) | ((y ?? 0) >> 4)]! + (y === undefined ? '=' : A[((y & 15) << 2) | ((z ?? 0) >> 6)]!) + (z === undefined ? '=' : A[z & 63]!);
    if (line.length > 8192) { out.push(line); line = ''; }
  }
  out.push(line);
  return out.join('');
}

export function fromBase64(s: string): Uint8Array {
  const out = new Uint8Array(Math.floor((s.length * 3) / 4) + 3);
  let n = 0, acc = 0, bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = REV[s.charCodeAt(i) & 255]!;
    if (v === 255) continue;
    acc = ((acc << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[n++] = (acc >> bits) & 255; }
  }
  return out.slice(0, n);
}

export function concat(parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  n = 0;
  for (const p of parts) { out.set(p, n); n += p.length; }
  return out;
}

/** A growing little-endian byte writer. */
export class ByteWriter {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  length = 0;
  private need(n: number) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  u8(v: number) { this.need(1); this.buf[this.length++] = v; return this; }
  u16(v: number) { this.need(2); this.view.setUint16(this.length, v, true); this.length += 2; return this; }
  i16(v: number) { this.need(2); this.view.setInt16(this.length, v, true); this.length += 2; return this; }
  u32(v: number) { this.need(4); this.view.setUint32(this.length, v >>> 0, true); this.length += 4; return this; }
  i32be(v: number) { this.need(4); this.view.setInt32(this.length, v, false); this.length += 4; return this; }
  f32(v: number) { this.need(4); this.view.setFloat32(this.length, v, true); this.length += 4; return this; }
  f64(v: number) { this.need(8); this.view.setFloat64(this.length, v, true); this.length += 8; return this; }
  i64(v: bigint) { this.need(8); this.view.setBigInt64(this.length, v, true); this.length += 8; return this; }
  bytes(b: Uint8Array) { this.need(b.length); this.buf.set(b, this.length); this.length += b.length; return this; }
  str(s: string | Uint8Array) { const b = typeof s === 'string' ? utf8(s) : s; return this.u32(b.length).bytes(b); }
  done() { return this.buf.slice(0, this.length); }
}

/** A bounds-checked little-endian byte reader. */
export class ByteReader {
  pos = 0;
  private view: DataView;
  constructor(readonly buf: Uint8Array) { this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); }
  private take(n: number) {
    if (n < 0 || this.pos + n > this.buf.length) throw new Error(`File ends early: wanted ${n} bytes at offset ${this.pos} of ${this.buf.length}`);
    const p = this.pos;
    this.pos += n;
    return p;
  }
  get left() { return this.buf.length - this.pos; }
  u8() { return this.buf[this.take(1)]!; }
  u16() { return this.view.getUint16(this.take(2), true); }
  i16() { return this.view.getInt16(this.take(2), true); }
  u32() { return this.view.getUint32(this.take(4), true); }
  i32() { return this.view.getInt32(this.take(4), true); }
  i32be() { return this.view.getInt32(this.take(4), false); }
  f32() { return this.view.getFloat32(this.take(4), true); }
  f64() { return this.view.getFloat64(this.take(8), true); }
  i64() { return this.view.getBigInt64(this.take(8), true); }
  bytes(n: number) { const p = this.take(n); return this.buf.subarray(p, p + n); }
  blob() { return this.bytes(this.u32()); }
}
