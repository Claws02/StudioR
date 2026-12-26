// Keeps StudioR working with no connection. The build fills in the version and the file list.
const VERSION = 'dev', FILES = [/* files */], NAME = 'studior-' + VERSION;
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => Promise.all(FILES.map((f) => c.add(new Request(f, { cache: 'reload' })))))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith('studior-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
// The page asks for this once the person agrees to reload, so an update never lands in the middle of work.
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || url.pathname.startsWith(scope.pathname + 'api/')) return;
  const key = e.request.mode === 'navigate' ? new URL('index.html', scope).href : e.request;
  e.respondWith(caches.open(NAME).then((c) => c.match(key, { ignoreVary: true })).then((hit) => hit || fetch(e.request)));
});
