import { fromUtf8, utf8 } from '@/shared/bytes';
import { ROOT, type SceneDoc } from '../doc';
import { insertModel, type ImportReport, loadPlace, type RawFile } from './items';
import { isBinary, readRbxl, writeRbxl, type WriteReport } from './rbxl';
import { openRbxArchive } from './rbx';
import { readRbxlx, writeRbxlx } from './rbxlx';

export type { ImportReport } from './items';

/** Reads .rbx, .rbxlx, .rbxm or .rbxmx by looking at the bytes, not the file name. */
export function readRoblox(bytes: Uint8Array): RawFile {
  if (isBinary(bytes)) return readRbxl(bytes);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const { place, notes } = openRbxArchive(bytes);
    const file = readRbxl(place);
    file.notes.push(...notes);
    return file;
  }
  const text = fromUtf8(bytes);
  if (!text.includes('<roblox')) throw new Error('This file is neither Roblox XML nor Roblox binary');
  return readRbxlx(text);
}
export const importPlace = (doc: SceneDoc, bytes: Uint8Array, name: string): ImportReport => loadPlace(doc, readRoblox(bytes), name);
export const importModel = (doc: SceneDoc, bytes: Uint8Array, parent: string) => insertModel(doc, readRoblox(bytes), parent);

export type PlaceFormat = 'rbxlx' | 'rbxl';
export interface ExportResult { bytes: Uint8Array; mime: string; losses: string[] }

export function exportPlace(doc: SceneDoc, format: PlaceFormat): ExportResult {
  const tops = [...doc.need(ROOT).children];
  return write(doc, tops, format, doc.meta.fileMeta);
}
export function exportModel(doc: SceneDoc, ids: string[], format: PlaceFormat): ExportResult {
  return write(doc, doc.topmost(ids), format, { ExplicitAutoJoints: 'true' });
}
function write(doc: SceneDoc, tops: string[], format: PlaceFormat, meta: Record<string, string>): ExportResult {
  if (format === 'rbxlx') return { bytes: utf8(writeRbxlx(doc, tops, meta)), mime: 'application/xml', losses: [] };
  const report: WriteReport = { losses: [] };
  return { bytes: writeRbxl(doc, tops, meta, report), mime: 'application/octet-stream', losses: report.losses };
}
