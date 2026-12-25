import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { type Env, handle, type Store } from './app.ts';
import { randomText } from './crypto.ts';

/** Runs StudioR and its server on any computer with Node 22.18 or newer: node server/node.ts */
const root = fileURLToPath(new URL('..', import.meta.url)), e = process.env;
export function fileStore(dir: string): Store {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'vault.json'), read = () => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>) : {});
  // Written beside and swapped in, so a crash never leaves half a file.
  const write = (v: Record<string, string>) => { writeFileSync(file + '.new', JSON.stringify(v), { mode: 0o600 }); chmodSync(file + '.new', 0o600); renameSync(file + '.new', file); };
  return { get: async (k) => read()[k] ?? null, put: async (k, v) => write({ ...read(), [k]: v }), delete: async (k) => { const all = read(); delete all[k]; write(all); } };
}
/** Settings come from the environment, else from a file only this user can read, made on the first run. */
export function settings(dir: string): { secret: string; passcode: string; fresh: boolean } {
  const file = join(dir, 'settings.json');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  let s = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { secret: string; passcode: string }) : null;
  const fresh = !s;
  if (!s) { s = { secret: randomText(32), passcode: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('').replace(/(.{4})(?=.)/g, '$1-') }; if (!e.STUDIOR_SECRET || !e.STUDIOR_PASSCODE) writeFileSync(file, JSON.stringify(s), { mode: 0o600 }); }
  return { secret: e.STUDIOR_SECRET ?? s.secret, passcode: e.STUDIOR_PASSCODE ?? s.passcode, fresh };
}
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.luau': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
/** The same rules public/_headers gives a static host. */
export const PAGE_HEADERS: Record<string, string> = {
  'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' https: http: data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless', 'permissions-policy': 'camera=(), microphone=(), geolocation=()', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
};
const toRequest = (q: IncomingMessage, origin: string) => { const headers = new Headers(); for (const [k, v] of Object.entries(q.headers)) if (v !== undefined && !k.startsWith(':')) headers.set(k, Array.isArray(v) ? v.join(', ') : v); const body = q.method !== 'GET' && q.method !== 'HEAD'; return new Request(new URL(q.url ?? '/', origin), { method: q.method ?? 'GET', headers, ...(body ? { body: Readable.toWeb(q) as ReadableStream, duplex: 'half' } : {}) } as RequestInit); };

export function start(o: { port: number; host: string; dir: string; site: string; env?: Partial<Env> }) {
  const s = settings(o.dir), site = resolve(o.site);
  const env: Env = { store: fileStore(o.dir), secret: s.secret, passcode: s.passcode, origins: (e.STUDIOR_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean), localAi: e.STUDIOR_LOCAL_AI === '1', ...(e.ROBLOX_CLIENT_ID ? { oauth: { clientId: e.ROBLOX_CLIENT_ID, ...(e.ROBLOX_CLIENT_SECRET ? { clientSecret: e.ROBLOX_CLIENT_SECRET } : {}) } } : {}), fetch: (...a) => fetch(...a), ...o.env };
  const srv = createServer(async (q, r) => {
    try {
      const origin = e.STUDIOR_URL ?? `${e.STUDIOR_TRUST_PROXY === '1' && q.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${q.headers.host ?? 'localhost'}`, url = new URL(q.url ?? '/', origin);
      if (url.pathname.startsWith('/api/')) {
        const a = await handle(toRequest(q, origin), env);
        r.writeHead(a.status, Object.fromEntries(a.headers));
        if (a.body) Readable.fromWeb(a.body as import('node:stream/web').ReadableStream).on('error', () => r.destroy()).pipe(r); else r.end();
        return;
      }
      let file = resolve(join(site, decodeURIComponent(url.pathname)));
      if (file !== site && !file.startsWith(site + sep)) { r.writeHead(403).end(); return; }
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!existsSync(file)) { r.writeHead(404, { 'content-type': 'text/plain' }).end(existsSync(join(site, 'index.html')) ? 'Not found' : 'Run "npm run build" first'); return; }
      r.writeHead(200, { ...PAGE_HEADERS, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache' }).end(readFileSync(file));
    } catch (x) { console.error('StudioR server:', x instanceof Error ? x.message : x); if (!r.headersSent) r.writeHead(500); r.end(); }
  });
  return new Promise<{ srv: typeof srv; port: number; passcode: string; fresh: boolean }>((ok) => srv.listen(o.port, o.host, () => ok({ srv, port: (srv.address() as { port: number }).port, passcode: s.passcode, fresh: s.fresh })));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { port, passcode, fresh } = await start({ port: Number(e.PORT ?? 4170), host: e.HOST ?? '0.0.0.0', dir: e.STUDIOR_DATA ?? join(root, '.studior'), site: e.STUDIOR_SITE ?? join(root, 'dist') });
  const lan = Object.values(networkInterfaces()).flat().find((n) => n?.family === 'IPv4' && !n.internal)?.address;
  console.log(`StudioR is running.\n  On this computer: http://localhost:${port}${lan ? `\n  On your iPad, same Wi-Fi: http://${lan}:${port}` : ''}\n${e.STUDIOR_PASSCODE ? '' : `  Passcode for publishing: ${passcode}${fresh ? ' (new, kept in .studior/settings.json)' : ''}`}`);
}
