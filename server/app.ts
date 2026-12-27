import { fillPath, type Operation, OPERATIONS, QUERY } from '../src/roblox/operations.ts';
import { open, randomText, same, seal, sha256, sign, verify } from './crypto.ts';

/**
 * StudioR's optional server. It exists for one reason: to keep Roblox and AI keys out of the browser.
 * One function takes a Request and returns a Response, so the same code runs on Node and on a Cloudflare Worker.
 */
export interface Store { get(key: string): Promise<string | null>; put(key: string, value: string): Promise<void>; delete(key: string): Promise<void> }
export interface Env {
  store: Store;
  /** Long random text that encrypts stored keys. Changing it makes them unreadable. */
  secret: string;
  /** What the person types once to use this server. */
  passcode: string;
  /** Other sites allowed to call this server, such as a GitHub Pages copy of StudioR. */
  origins: string[];
  /** Let AI services on the local network be used. Off on a public host, so it cannot be used to reach into one. */
  localAi: boolean;
  oauth?: { clientId: string; clientSecret?: string } | undefined;
  fetch: typeof fetch;
  now?: () => number;
}
interface Session { exp: number; id: string }
interface Tokens { access: string; refresh: string; until: number; scope: string; user: string; name: string }
interface AiService { url: string; hint: string }
const HOURS = 3600_000, SESSION = 12 * HOURS, MAX_FILE = 100 * 1024 * 1024, MAX_JSON = 4 * 1024 * 1024;

class Refuse extends Error { status: number; hint: string; constructor(status: number, message: string, hint = '') { super(message); this.status = status; this.hint = hint; } }
const json = (v: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const cookieOf = (r: Request) => /(?:^|;\s*)(?:__Host-)?studior=([^;]+)/.exec(r.headers.get('cookie') ?? '')?.[1];
async function readJson(r: Request): Promise<Record<string, unknown>> {
  if (Number(r.headers.get('content-length') ?? 0) > MAX_JSON) throw new Refuse(413, 'That request is too large');
  const t = await r.text();
  if (t.length > MAX_JSON) throw new Refuse(413, 'That request is too large');
  try { const v: unknown = t ? JSON.parse(t) : {}; if (typeof v === 'object' && v && !Array.isArray(v)) return v as Record<string, unknown>; } catch { /* below */ }
  throw new Refuse(400, 'The request was not valid JSON');
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url), origin = req.headers.get('origin'), sameSite = !origin || origin === url.origin, allowed = sameSite || env.origins.includes(origin);
  const cors: Record<string, string> = origin && !sameSite && allowed ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'Origin' } : {};
  if (req.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: { ...cors, 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'content-type, authorization, x-studior, x-studior-request', 'access-control-max-age': '600' } });
  let out: Response;
  try {
    if (!allowed) throw new Refuse(403, 'This server does not accept requests from that site', 'Add the site to STUDIOR_ORIGINS.');
    out = await route(req, url, env);
  } catch (e) {
    out = e instanceof Refuse ? json({ error: e.message, hint: e.hint }, e.status) : json({ error: 'The server ran into a problem', hint: '' }, 500);
    if (!(e instanceof Refuse)) console.error('StudioR server:', e instanceof Error ? e.message : e);
  }
  const headers = new Headers(out.headers);
  for (const [k, v] of Object.entries({ ...cors, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })) headers.set(k, v);
  return new Response(out.body, { status: out.status, headers });
}

async function route(req: Request, url: URL, env: Env): Promise<Response> {
  const p = url.pathname.replace(/^\/api/, ''), now = env.now?.() ?? Date.now();
  if (p === '/health' && req.method === 'GET') return json({ ok: true, app: 'studior', api: 1, oauth: !!env.oauth });
  if (p === '/session' && req.method === 'POST') return signIn(req, url, env, now);
  if (p === '/roblox/oauth/callback' && req.method === 'GET') return oauthDone(url, env, now);

  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1] ?? cookieOf(req), who = token ? await verify<Session>(env.secret, token) : null;
  if (!who) throw new Refuse(401, 'Sign in to this server first');
  // A header no plain link or form can send, so another site cannot act through the person's cookie.
  if (req.method !== 'GET' && req.headers.get('x-studior') !== '1') throw new Refuse(403, 'That request did not come from StudioR');

  if (p === '/session' && req.method === 'DELETE') return json({ ok: true }, 200, { 'set-cookie': cookie(url, '', 0) });
  if (p === '/roblox/account' && req.method === 'GET') return json(await account(env));
  if (p === '/roblox/key' && req.method === 'POST') return json(await saveKey(await readJson(req), env));
  if (p === '/roblox/disconnect' && req.method === 'POST') { await disconnect(env); return json({ ok: true }); }
  if (p === '/roblox/oauth/start' && req.method === 'POST') return json(await oauthStart(url, env, now));
  if (p === '/log' && req.method === 'GET') return json({ log: JSON.parse((await env.store.get('log')) ?? '[]') as unknown });
  const call = /^\/roblox\/call\/(\w+)$/.exec(p);
  if (call && req.method === 'POST') return callRoblox(call[1]!, req, env, now);
  if (p === '/ai' && req.method === 'GET') return json({ services: Object.fromEntries(Object.entries(await services(env)).map(([k, s]) => [k, { url: s.url, hint: s.hint }])) });
  if (p === '/ai' && req.method === 'POST') return json(await saveService(await readJson(req), env));
  const ai = /^\/ai\/([\w-]+)\/(models|chat\/completions)$/.exec(p);
  if (ai) return callAi(ai[1]!, ai[2]!, req, env);
  throw new Refuse(404, 'There is nothing at that address');
}

// ---------------------------------------------------------------- signing in to this server
const cookie = (url: URL, value: string, age: number) => (url.protocol === 'https:' ? `__Host-studior=${value}; Secure` : `studior=${value}`) + `; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}`;
async function signIn(req: Request, url: URL, env: Env, now: number): Promise<Response> {
  const body = await readJson(req), tries = JSON.parse((await env.store.get('tries')) ?? '{"n":0,"at":0}') as { n: number; at: number };
  // Ten wrong codes, then a wait that doubles. Counted for the whole server, because it has one owner.
  const wait = tries.n < 10 ? 0 : Math.min(HOURS, 30_000 * 2 ** (tries.n - 10));
  if (now < tries.at + wait) throw new Refuse(429, 'Too many wrong passcodes', `Try again in ${Math.ceil((tries.at + wait - now) / 1000)} seconds.`);
  if (typeof body.passcode !== 'string' || !(await same(body.passcode, env.passcode))) { await env.store.put('tries', JSON.stringify({ n: tries.n + 1, at: now })); throw new Refuse(401, 'That is not this server\'s passcode'); }
  if (tries.n) await env.store.delete('tries');
  const token = await sign(env.secret, { exp: now + SESSION, id: randomText(9) } satisfies Session);
  // Safari does not keep cookies from another site, so a separate copy of StudioR gets a short-lived pass instead.
  return json({ ok: true, ...(body.pass === true ? { pass: token } : {}) }, 200, { 'set-cookie': cookie(url, token, SESSION / 1000) });
}

// ---------------------------------------------------------------- the vault
const put = async (env: Env, name: string, v: unknown) => env.store.put(name, await seal(env.secret, name, JSON.stringify(v)));
async function take<T>(env: Env, name: string): Promise<T | null> { const s = await env.store.get(name), t = s && (await open(env.secret, name, s)); return t ? (JSON.parse(t) as T) : null; }
async function note(env: Env, line: Record<string, unknown>) { const log = JSON.parse((await env.store.get('log')) ?? '[]') as unknown[]; log.push(line); await env.store.put('log', JSON.stringify(log.slice(-200))); }

// ---------------------------------------------------------------- the Roblox account
interface KeyInfo { name: string; user: string; scopes: string[]; universes: string[]; expires: string | null; enabled: boolean }
async function introspect(env: Env, key: string): Promise<KeyInfo> {
  const r = await env.fetch('https://apis.roblox.com/api-keys/v1/introspect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apiKey: key }) });
  if (!r.ok) throw new Refuse(400, 'Roblox did not accept that key', r.status === 429 ? 'It is asking us to slow down. Try again in a minute.' : 'Copy the whole key again, or make a new one.');
  const j = (await r.json()) as { name?: string; authorizedUserId?: number | string; scopes?: { name: string; operations: string[]; universeIds?: string[] }[]; enabled?: boolean; expired?: boolean; expirationTimeUtc?: string };
  if (j.enabled === false || j.expired) throw new Refuse(400, j.expired ? 'That key has expired' : 'That key is turned off', 'Make a new one on Roblox\'s key page.');
  return { name: j.name ?? '', user: String(j.authorizedUserId ?? ''), scopes: (j.scopes ?? []).flatMap((s) => s.operations.map((o) => `${s.name}:${o}`)), universes: [...new Set((j.scopes ?? []).flatMap((s) => s.universeIds ?? []))], expires: j.expirationTimeUtc ?? null, enabled: true };
}
async function saveKey(body: Record<string, unknown>, env: Env) {
  const key = typeof body.key === 'string' ? body.key.trim() : '';
  if (key.length < 20 || key.length > 4000 || /\s/.test(key)) throw new Refuse(400, 'That does not look like a Roblox API key');
  const info = await introspect(env, key);
  await put(env, 'roblox-key', { key, info });
  return { ok: true, ...(await account(env)) };
}
async function disconnect(env: Env) {
  const t = await take<Tokens>(env, 'roblox-oauth');
  if (t && env.oauth) await env.fetch('https://apis.roblox.com/oauth/v1/token/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ token: t.refresh, client_id: env.oauth.clientId, client_secret: env.oauth.clientSecret }) }).catch(() => {});
  await env.store.delete('roblox-key');
  await env.store.delete('roblox-oauth');
}
/** What the page may know about the connection. The key itself is never part of an answer. */
async function account(env: Env) {
  const k = await take<{ info: KeyInfo }>(env, 'roblox-key'), t = await take<Tokens>(env, 'roblox-oauth');
  return { key: k ? k.info : null, oauth: t ? { user: t.user, name: t.name, scopes: t.scope.split(' ') } : null, oauthReady: !!env.oauth };
}
const form = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).filter((e): e is [string, string] => e[1] !== undefined)).toString();
const callback = (url: URL) => `${url.origin}/api/roblox/oauth/callback`;
const OAUTH_SCOPES = 'openid profile asset:read asset:write universe:write universe.place:write universe-messaging-service:publish';
async function oauthStart(url: URL, env: Env, now: number) {
  if (!env.oauth) throw new Refuse(400, 'Sign in with Roblox is not set up on this server', 'It needs your own OAuth app. See docs/roblox/connect.md.');
  const state = randomText(24), verifier = randomText(48);
  await put(env, 'oauth-state', { state, verifier, exp: now + 600_000 });
  return { url: `https://apis.roblox.com/oauth/v1/authorize?${form({ client_id: env.oauth.clientId, redirect_uri: callback(url), scope: OAUTH_SCOPES, response_type: 'code', state, code_challenge: await sha256(verifier), code_challenge_method: 'S256' })}` };
}
async function tokens(env: Env, body: Record<string, string | undefined>, now: number, old?: Tokens): Promise<Tokens> {
  const r = await env.fetch('https://apis.roblox.com/oauth/v1/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ ...body, client_id: env.oauth!.clientId, client_secret: env.oauth!.clientSecret }) });
  if (!r.ok) throw new Refuse(401, 'Roblox ended that sign-in', 'Connect your account again.');
  const j = (await r.json()) as { access_token: string; refresh_token: string; expires_in: number; scope: string };
  let user = old?.user ?? '', name = old?.name ?? '';
  if (!old) { const u = await env.fetch('https://apis.roblox.com/oauth/v1/userinfo', { headers: { authorization: `Bearer ${j.access_token}` } }); if (u.ok) { const i = (await u.json()) as { sub?: string; preferred_username?: string; name?: string }; user = i.sub ?? ''; name = i.preferred_username ?? i.name ?? ''; } }
  return { access: j.access_token, refresh: j.refresh_token, until: now + (j.expires_in - 60) * 1000, scope: j.scope, user, name };
}
async function oauthDone(url: URL, env: Env, now: number): Promise<Response> {
  const page = (text: string, status = 200) => new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>StudioR</title><body style="font:17px system-ui;padding:2rem"><p>${text}</p><p>You can close this page and go back to StudioR.</p>`, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } });
  const saved = await take<{ state: string; verifier: string; exp: number }>(env, 'oauth-state');
  await env.store.delete('oauth-state');
  if (!env.oauth || !saved || saved.exp < now || !(await same(url.searchParams.get('state') ?? '', saved.state))) return page('That sign-in link is not valid any more. Start again from StudioR.', 400);
  const code = url.searchParams.get('code');
  if (!code) return page('Roblox did not connect the account.', 400);
  await put(env, 'roblox-oauth', await tokens(env, { grant_type: 'authorization_code', code, code_verifier: saved.verifier, redirect_uri: callback(url) }, now));
  return page('Your Roblox account is connected.');
}
async function credentials(env: Env, op: Operation, now: number): Promise<Record<string, string>> {
  // Public lists take no key, so they never get one.
  if (!op.scopes.length && !op.keyed) return {};
  const k = await take<{ key: string; info: KeyInfo }>(env, 'roblox-key');
  if (k) return { 'x-api-key': k.key };
  let t = await take<Tokens>(env, 'roblox-oauth');
  if (!t || !env.oauth) throw new Refuse(409, 'No Roblox account is connected');
  if (t.until < now) { t = await tokens(env, { grant_type: 'refresh_token', refresh_token: t.refresh }, now, t); await put(env, 'roblox-oauth', t); }
  return { authorization: `Bearer ${t.access}` };
}

/** Sends one listed operation to Roblox. The page names the operation and its ids; the address and the key are ours. */
async function callRoblox(name: string, req: Request, env: Env, now: number): Promise<Response> {
  if (!Object.hasOwn(OPERATIONS, name)) throw new Refuse(404, `StudioR has no Roblox request called "${name}"`);
  const op: Operation = OPERATIONS[name as keyof typeof OPERATIONS];
  let params: Record<string, unknown>, query: Record<string, unknown> = {}, body: BodyInit | undefined;
  const headers = await credentials(env, op, now);
  if (op.body === 'file') {
    if (Number(req.headers.get('content-length') ?? 0) > MAX_FILE) throw new Refuse(413, 'Files can be at most 100 MB');
    const f = await req.formData(), file = f.get('file'), meta = f.get('request');
    if (!(file instanceof Blob) || typeof meta !== 'string') throw new Refuse(400, 'The upload is missing its file or its description');
    params = JSON.parse(String(f.get('params') ?? '{}')) as Record<string, unknown>;
    const out = new FormData();
    out.set('request', meta);
    out.set('fileContent', file, file instanceof File ? file.name : 'file');
    body = out;
  } else {
    const j = await readJson(req);
    params = (j.params ?? {}) as Record<string, unknown>; query = (j.query ?? {}) as Record<string, unknown>;
    if (op.body === 'json') { headers['content-type'] = 'application/json'; body = JSON.stringify(j.body ?? {}); }
  }
  let path: string;
  try { path = fillPath(op.path, params); } catch (e) { throw new Refuse(400, (e as Error).message); }
  const target = new URL(`https://${op.host}${path}`);
  for (const [k, v] of Object.entries(query)) { if (!QUERY.has(k)) throw new Refuse(400, `${k} is not an option here`); target.searchParams.set(k, String(v)); }
  let r: Response;
  try { r = await env.fetch(target.href, { method: op.method, headers, ...(body !== undefined ? { body } : {}), redirect: 'manual' }); } catch { throw new Refuse(502, 'Roblox could not be reached', 'Check this server\'s connection and try again.'); }
  if (op.risk !== 'read') await note(env, { at: now, op: name, params, status: r.status });
  const text = await r.text();
  if (!r.ok) throw new Refuse(r.status >= 500 ? 502 : r.status, `Roblox answered ${r.status}: ${problem(text)}`, advice(r.status, op));
  return new Response(text || '{}', { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
function problem(t: string): string { try { const j = JSON.parse(t) as { message?: string; code?: string; errors?: { message?: string }[]; error?: { message?: string } | string }; return j.message ?? j.errors?.[0]?.message ?? (typeof j.error === 'string' ? j.error : j.error?.message) ?? j.code ?? 'no reason given'; } catch { return t.slice(0, 160).replace(/<[^>]*>/g, ' ').trim() || 'no reason given'; } }
const advice = (s: number, op: Operation) => (s === 401 ? 'The key is not valid any more. Connect a new one.' : s === 403 ? (op.scopes.length ? `The key may lack a permission: ${op.scopes.join(' or ')}, or may not cover this experience.` : 'Check the id, and that the key covers this experience.') : s === 404 ? 'Check that the experience and place still exist and belong to this account.' : s === 409 ? 'Someone may be editing the place in Studio right now. Close that session and try again.' : s === 429 ? 'Roblox limits how often this can run. Wait a minute.' : s >= 500 ? 'The problem is on Roblox\'s side. status.roblox.com shows known trouble.' : '');

// ---------------------------------------------------------------- AI services that need a key
const services = async (env: Env) => (await take<Record<string, AiService & { key: string }>>(env, 'ai')) ?? {};
const isLocal = (h: string) => /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[|::)/.test(h) || !h.includes('.') || h.endsWith('.local') || h.endsWith('.internal');
async function saveService(body: Record<string, unknown>, env: Env) {
  const name = String(body.name ?? ''), all = await services(env);
  if (!/^[\w-]{1,40}$/.test(name)) throw new Refuse(400, 'Name the service with letters, numbers and dashes');
  if (body.remove === true) { delete all[name]; await put(env, 'ai', all); return { ok: true }; }
  let u: URL;
  try { u = new URL(String(body.url)); } catch { throw new Refuse(400, 'That address is not valid'); }
  if (u.username || u.password || (isLocal(u.hostname) ? !env.localAi : u.protocol !== 'https:')) throw new Refuse(400, isLocal(u.hostname) ? 'This server does not reach into its own network' : 'The address must start with https://', isLocal(u.hostname) ? 'Set STUDIOR_LOCAL_AI=1 on a server you run at home.' : '');
  const key = typeof body.key === 'string' ? body.key.trim() : '';
  all[name] = { url: u.href.replace(/\/+$/, ''), key: key || (all[name]?.key ?? ''), hint: key ? `ends in ${key.slice(-4)}` : (all[name]?.hint ?? 'no key') };
  await put(env, 'ai', all);
  return { ok: true, hint: all[name].hint };
}
async function callAi(name: string, what: string, req: Request, env: Env): Promise<Response> {
  const s = (await services(env))[name];
  if (!s) throw new Refuse(404, `This server has no AI service called "${name}"`, 'Add it in Server settings.');
  if ((what === 'models') !== (req.method === 'GET')) throw new Refuse(405, 'That is not how this address is used');
  const headers: Record<string, string> = { ...(s.key ? { authorization: `Bearer ${s.key}` } : {}), ...(req.method === 'POST' ? { 'content-type': 'application/json' } : {}) };
  let r: Response;
  try { r = await env.fetch(`${s.url}/${what}`, { method: req.method, headers, ...(req.method === 'POST' ? { body: JSON.stringify(await readJson(req)) } : {}), redirect: 'manual', signal: req.signal }); } catch (e) { if (e instanceof Refuse) throw e; throw new Refuse(502, 'The AI service could not be reached'); }
  // Streams straight through, so answers appear as they are written.
  return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' } });
}
