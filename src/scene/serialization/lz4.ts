/** Decodes one raw LZ4 block (no frame), as used in RBXL chunks. */
export function lz4Decode(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  let i = 0, o = 0;
  const bad = () => new Error('Damaged LZ4 data');
  while (i < src.length) {
    const token = src[i++]!;
    let lit = token >> 4;
    if (lit === 15) for (let b = 255; b === 255; lit += b) { if (i >= src.length) throw bad(); b = src[i++]!; }
    if (i + lit > src.length || o + lit > size) throw bad();
    out.set(src.subarray(i, i + lit), o);
    i += lit; o += lit;
    if (i >= src.length) break;
    if (i + 2 > src.length) throw bad();
    const off = src[i]! | (src[i + 1]! << 8);
    i += 2;
    let len = (token & 15) + 4;
    if ((token & 15) === 15) for (let b = 255; b === 255; len += b) { if (i >= src.length) throw bad(); b = src[i++]!; }
    if (off === 0 || off > o || o + len > size) throw bad();
    for (let k = 0; k < len; k++, o++) out[o] = out[o - off]!;
  }
  if (o !== size) throw bad();
  return out;
}

/** Greedy LZ4 block encoder. */
export function lz4Encode(src: Uint8Array): Uint8Array {
  const n = src.length;
  const out = new Uint8Array(n + Math.ceil(n / 255) + 32);
  let o = 0, anchor = 0;
  const table = new Int32Array(1 << 14).fill(-1);
  const read32 = (p: number) => src[p]! | (src[p + 1]! << 8) | (src[p + 2]! << 16) | (src[p + 3]! << 24);
  const len255 = (v: number) => { for (; v >= 255; v -= 255) out[o++] = 255; out[o++] = v; };
  const emit = (end: number, match: number, off: number) => {
    const lit = end - anchor;
    const m = match - 4;
    out[o++] = (Math.min(lit, 15) << 4) | (match ? Math.min(m, 15) : 0);
    if (lit >= 15) len255(lit - 15);
    out.set(src.subarray(anchor, end), o);
    o += lit;
    if (!match) return;
    out[o++] = off & 255;
    out[o++] = off >> 8;
    if (m >= 15) len255(m - 15);
  };
  // The format wants the last 5 bytes as literals and no match starting in the last 12.
  const lastMatch = n - 12;
  for (let i = 0; i < lastMatch; ) {
    const v = read32(i);
    const h = Math.imul(v, 2654435761) >>> 18;
    const ref = table[h]!;
    table[h] = i;
    if (ref >= 0 && i - ref <= 65535 && read32(ref) === v) {
      let len = 4;
      while (i + len < n - 5 && src[ref + len] === src[i + len]) len++;
      emit(i, len, i - ref);
      i += len;
      anchor = i;
    } else i++;
  }
  emit(n, 0, 0);
  return out.slice(0, o);
}
