import { editor, type Tool } from '@/editor/editor';
import { saveNow } from './project';

/** Keyboard shortcuts for an iPad keyboard or a computer. They follow Roblox Studio where a browser allows it. */
export function shortcuts() {
  const tools: Record<string, Tool> = { '1': 'select', '2': 'move', '3': 'scale', '4': 'rotate' };
  const on = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (editor.playing || t.closest('input,textarea,select,.cm-editor,[role="dialog"]')) { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); void saveNow(); } return; }
    const k = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey;
    const run = cmd
      ? { z: () => (e.shiftKey ? editor.doc.redo() : editor.doc.undo()), y: () => editor.doc.redo(), d: () => editor.duplicate(), c: () => editor.copy(), x: () => editor.cut(), v: () => editor.paste(), g: () => editor.group(), u: () => editor.ungroup(), s: () => void saveNow(), a: () => editor.select(editor.doc.children(editor.doc.service('Workspace')!.id).filter((n) => !['Camera', 'Terrain'].includes(n.cls)).map((n) => n.id)), l: () => editor.set({ localSpace: !editor.localSpace }), '1': () => editor.set({ tool: 'select' }), '2': () => editor.set({ tool: 'move' }), '3': () => editor.set({ tool: 'scale' }), '4': () => editor.set({ tool: 'rotate' }) }[k]
      : { delete: () => editor.remove(), backspace: () => editor.remove(), f: () => editor.focusView(editor.selection), escape: () => editor.select([]), r: () => editor.turn([0, 1, 0], e.shiftKey ? -90 : 90), t: () => editor.turn([1, 0, 0], 90), g: () => editor.dropToGround(), f5: () => editor.set({ playing: true }), arrowup: () => editor.nudge(e.shiftKey ? [0, 1, 0] : [0, 0, -1]), arrowdown: () => editor.nudge(e.shiftKey ? [0, -1, 0] : [0, 0, 1]), arrowleft: () => editor.nudge([-1, 0, 0]), arrowright: () => editor.nudge([1, 0, 0]) }[k] ?? (tools[k] ? () => editor.set({ tool: tools[k]! }) : undefined);
    if (run) { e.preventDefault(); run(); }
  };
  addEventListener('keydown', on);
  return () => removeEventListener('keydown', on);
}
