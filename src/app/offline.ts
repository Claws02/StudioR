import { editor } from '@/editor/editor';

/** Offline use, and updates that wait for the person. Only a built copy over https (or localhost) can have this. */
export function offline(ready: (update: () => void) => void) {
  let can = false;
  try { can = !!navigator.serviceWorker; } catch { /* a page shown inside a locked frame: reading this alone is refused */ }
  if (!import.meta.env.PROD || !can) return;
  void navigator.serviceWorker.register('./sw.js').then((r) => {
    const offer = (w: ServiceWorker) => { if (navigator.serviceWorker.controller) ready(() => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload()); w.postMessage('update'); }); };
    if (r.waiting) offer(r.waiting);
    r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') { if (navigator.serviceWorker.controller) offer(w); else editor.toast('StudioR now works offline', 'ok'); } }); });
  }).catch(() => { /* private browsing or an embedded page: everything but offline use still works */ });
}
