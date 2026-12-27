// Keeps StudioR working with no connection. The build fills in the version and the file list.
const VERSION = 'dev', FILES = [/* files */], NAME = 'studior-' + VERSION;
const PAGE = new URL('index.html', self.registration.scope).href;
// Some hosts, Cloudflare among them, answer /index.html with a redirect to /. Browsers refuse to open a page from a saved
// answer that was redirected, so the page is asked for by its folder, and any saved answer loses the mark.
const plain = (r) => (r.redirected ? new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers }) : r);
const save = async (c, f) => { const r = await fetch(new Request(f === 'index.html' ? './' : f, { cache: 'reload' })); if (!r.ok) throw new Error(f + ': ' + r.status); await c.put(f, plain(r)); };
// The first release saved the page with that mark, so StudioR opened once and then never again. Such a device has no working page to ask
// for the update: step in at once there, and only there.
const stuck = async () => { for (const n of await caches.keys()) if (n.startsWith('studior-') && n !== NAME && (await (await caches.open(n)).match(PAGE))?.redirected) return true; return false; };
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => Promise.all(FILES.map((f) => save(c, f)))).then(stuck).then((yes) => (yes ? self.skipWaiting() : undefined))));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((n) => n.startsWith('studior-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
// The page asks for this once the person agrees to reload, so an update never lands in the middle of work.
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), scope = new URL(self.registration.scope);
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname) || url.pathname.startsWith(scope.pathname + 'api/')) return;
  const key = e.request.mode === 'navigate' ? PAGE : e.request;
  e.respondWith(caches.open(NAME).then((c) => c.match(key, { ignoreVary: true })).then((hit) => (hit ? plain(hit) : fetch(e.request))));
});
