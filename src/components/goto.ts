import { editor } from '@/editor/editor';
/** The line an error or a search asked to see. The script editor reads it when it opens. */
export const target: { id: string; line: number } = { id: '', line: 0 };
export function goToLine(id: string, line: number) { target.id = id; target.line = line; if (editor.activeScript === id) editor.set({ activeScript: null }); setTimeout(() => editor.openScript(id), 0); }
