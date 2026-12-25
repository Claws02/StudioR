import { editor } from '@/editor/editor';
export const docsTarget: { page: string; member?: string | undefined } = { page: '' };
/** Opens the reference panel, on a page if one is given. */
export function showDocs(page = '', member?: string) { docsTarget.page = page; docsTarget.member = member; editor.set({ panel: 'docs' }); editor.bump(); }
