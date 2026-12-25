import { ByteReader, fromUtf8 } from '@/shared/bytes';
import { isBinary } from './rbxl';

/**
 * Roblox's newer .rbx file (Studio 0.751, December 2026) is a ZIP holding manifest.jsonl and objects/<hash>.
 * In every sample seen so far one object is a complete .rbxl, stored without compression, so that is what this reads.
 * The layout is not documented by Roblox: anything else in the archive is reported, not guessed at.
 */
export function openRbxArchive(buf: Uint8Array): { place: Uint8Array; notes: string[] } {
  const notes: string[] = [];
  const places: Uint8Array[] = [];
  const end = findEnd(buf);
  const r = new ByteReader(buf);
  r.pos = end + 10;
  const count = r.u16();
  r.u32();
  let at = r.u32();
  for (let i = 0; i < count; i++) {
    r.pos = at;
    if (r.u32() !== 0x02014b50) throw new Error('This .rbx archive has a damaged index');
    r.pos = at + 10;
    const method = r.u16();
    r.pos = at + 20;
    const packed = r.u32();
    r.u32();
    const nameLen = r.u16(), extra = r.u16(), comment = r.u16();
    r.pos = at + 42;
    const local = r.u32();
    const name = fromUtf8(r.bytes(nameLen));
    at += 46 + nameLen + extra + comment;
    r.pos = local + 26;
    const ln = r.u16(), le = r.u16();
    r.bytes(ln + le);
    if (method !== 0) { notes.push(`"${name}" in the archive is compressed in a way StudioR does not read yet`); continue; }
    const data = r.bytes(packed);
    if (isBinary(data)) places.push(data);
    else if (name !== 'manifest.jsonl') notes.push(`"${name}" in the archive was not recognised`);
  }
  if (places.length !== 1) throw new Error(`Expected one place inside this .rbx archive and found ${places.length}. In Studio, use "Save to File As" and pick .rbxl.`);
  return { place: places[0]!, notes };
}

function findEnd(b: Uint8Array): number {
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) return i;
  throw new Error('This archive is incomplete');
}
