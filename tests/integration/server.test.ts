import { expect, test } from 'vitest';
import { RobloxClient } from '@/roblox/client';
import { ENGINE_CHECK, compareWithEngine, publishPlace, type PublishStep } from '@/roblox/publish';
import { SceneDoc } from '@/scene/doc';
import { importModel, importPlace } from '@/scene/serialization';
import { humanoid15 } from '@/ai/kits/build';
import { addPreset } from '@/scene/anim/clip';
import { jointsOf } from '@/scene/anim/rig';
import { newPlace } from '@/scene/template';
import { pv } from '@/scene/values/types';
import { handle } from '../../server/app';
import { play } from '../preview/play';
import { fakeRoblox, KEY, serverEnv } from './roblox-cloud';

const SITE = 'http://home:4170', post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(`${SITE}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-studior': '1', ...headers }, body: JSON.stringify(body) });
/** A browser on the same site: keeps the cookie, as Safari would. */
function browser(env: ReturnType<typeof serverEnv>, url = '') {
  let cookie = '';
  const seen: string[] = [];
  const send: typeof fetch = async (i, init) => { const r = await handle(new Request(new URL(String(i), SITE), { ...init, headers: { ...(init?.headers as Record<string, string>), ...(cookie ? { cookie } : {}) } }), env), set = r.headers.get('set-cookie'); if (set && !url) cookie = set.split(';')[0]!; seen.push(await r.clone().text(), JSON.stringify([...r.headers].filter(([k]) => k !== 'set-cookie'))); return r; };
  return { client: new RobloxClient(url, '', send), seen, cookie: () => cookie };
}

test('a passcode opens the server; guessing locks it', async () => {
  let now = 1e12;
  const env = serverEnv({ now: () => now });
  expect((await handle(new Request(`${SITE}/api/roblox/account`), env)).status).toBe(401);
  for (let i = 0; i < 10; i++) expect((await handle(post('/session', { passcode: `guess${i}` }), env)).status).toBe(401);
  expect((await handle(post('/session', { passcode: env.passcode }), env)).status).toBe(429);
  now += 3600_000;
  const r = await handle(post('/session', { passcode: env.passcode }), env), c = r.headers.get('set-cookie')!;
  expect(r.status).toBe(200);
  expect(c).toMatch(/HttpOnly; SameSite=Strict/);
  expect(await r.json()).toEqual({ ok: true });
});
test('sign-ins expire, and changed ones are refused', async () => {
  const env = serverEnv(), t = ((await (await handle(post('/session', { passcode: env.passcode, pass: true }), env)).json()) as { pass: string }).pass, ask = (p: string, now?: number) => handle(new Request(`${SITE}/api/roblox/account`, { headers: { authorization: `Bearer ${p}` } }), env).then((r) => r.status + (now ?? 0));
  expect(await ask(t)).toBe(200);
  const [body, mac] = t.split('.') as [string, string];
  expect(await ask(`${btoa(atob(body).replace(/\d{13}/, '9999999999999')).replace(/=+$/, '')}.${mac}`)).toBe(401);
  expect((await handle(new Request(`${SITE}/api/roblox/account`, { headers: { authorization: `Bearer ${t}` } }), { ...env, secret: 'another-secret-another-secret' })).status).toBe(401);
});
test('other sites cannot use it: wrong origins, and requests without our header', async () => {
  const env = serverEnv(), t = ((await (await handle(post('/session', { passcode: env.passcode, pass: true }), env)).json()) as { pass: string }).pass, auth = { authorization: `Bearer ${t}` };
  expect((await handle(post('/roblox/disconnect', {}, { ...auth, origin: 'https://evil.example' }), env)).status).toBe(403);
  expect((await handle(post('/roblox/disconnect', {}, { ...auth, 'x-studior': '' }), env)).status).toBe(403);
  const ok = await handle(post('/roblox/disconnect', {}, { ...auth, origin: 'https://studior.example' }), env);
  expect(ok.headers.get('access-control-allow-origin')).toBe('https://studior.example');
});
test('the key goes in once, is stored encrypted, and never comes back out', async () => {
  const rb = fakeRoblox(), env = serverEnv({ fetch: rb.send }), b = browser(env);
  await b.client.signIn(env.passcode);
  await expect(b.client.saveKey('short')).rejects.toThrow('does not look like');
  await expect(b.client.saveKey('x'.repeat(40))).rejects.toThrow('Roblox did not accept that key');
  const a = await b.client.saveKey(KEY);
  expect(a.key).toMatchObject({ name: 'StudioR', user: '42', scopes: ['universe-places:write', 'universe:publish'], universes: ['1001'] });
  await b.client.account(); await b.client.experiences('42'); await b.client.history('2002');
  expect(b.seen.join('\n')).not.toContain(KEY);
  expect([...env.store.data.values()].join('\n')).not.toContain(KEY);
  expect(rb.hits.at(-1)!.headers.get('x-api-key')).toBe(KEY);
  // Public lists are asked for without the key.
  expect(rb.hits.find((h) => h.url.hostname === 'games.roblox.com')!.headers.get('x-api-key')).toBeNull();
  // A private experience answers only to its owner's key, though the request needs no permission.
  expect(await b.client.experience('1001')).toEqual({ id: '1001', name: 'Private Test', rootPlace: '2002' });
  expect(rb.hits.at(-1)!.headers.get('x-api-key')).toBe(KEY);
  await b.client.disconnect();
  await expect(b.client.history('2002')).rejects.toThrow('No Roblox account is connected');
});
test('only listed requests reach Roblox', async () => {
  const rb = fakeRoblox(), env = serverEnv({ fetch: rb.send }), b = browser(env);
  await b.client.signIn(env.passcode); await b.client.saveKey(KEY);
  const n = rb.hits.length;
  await expect(b.client.request('/roblox/call/deleteEverything', { method: 'POST', body: '{}' })).rejects.toThrow('no Roblox request called');
  await expect(b.client.request('/roblox/call/constructor', { method: 'POST', body: '{}' })).rejects.toThrow('no Roblox request called');
  await expect(b.client.call('history', { place: '1/../../x' })).rejects.toThrow('place must be a number');
  await expect(b.client.call('history', { place: '1' }, { query: { admin: 'true' } })).rejects.toThrow('not an option');
  expect(rb.hits.length).toBe(n);
});

test('publishing: pictures first, then the file, then waiting for Roblox to say it is live', async () => {
  const rb = fakeRoblox(), env = serverEnv({ fetch: rb.send }), b = browser(env), doc = newPlace('Pub');
  await b.client.signIn(env.passcode); await b.client.saveKey(KEY);
  const part = doc.find('Workspace.Baseplate')!;
  doc.create('Decal', part.id, { props: { Texture: pv('ContentId', 'studior://asset/pic1') } });
  const saved: string[] = [];
  let last: PublishStep[] = [];
  const r = await publishPlace({ client: b.client, doc, user: '42', place: '2002', publish: true, assets: [{ id: 'pic1', project: 'p', name: 'Logo', type: 'image/png', data: new Uint8Array([1, 2, 3]) }, { id: 'unused', project: 'p', name: 'x', type: 'image/png', data: new Uint8Array([1]) }], saveAsset: async (a) => { saved.push(a.robloxId!); }, onStep: (s) => (last = s), wait: async () => {} });
  expect(r).toMatchObject({ version: '7', published: true, pictures: 1 });
  expect(last.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done']);
  expect(last[3]!.note).toBe('Version 7 is live');
  expect(saved).toEqual(['777']);
  const image = rb.hits.find((h) => h.url.pathname === '/assets/v1/assets')!.body as { request: object }, sent = rb.hits.find((h) => h.method === 'PATCH')!.body as { request: object; file: File };
  expect(image.request).toMatchObject({ assetType: 'Image', displayName: 'Logo', creationContext: { creator: { userId: '42' } } });
  expect(sent.request).toEqual({ assetId: 2002, assetType: 'Place', published: true });
  expect(sent.file.type).toBe('application/octet-stream');
  // The bytes Roblox gets are a real place file with the uploaded picture's id in it.
  const back = new SceneDoc();
  importPlace(back, new Uint8Array(await sent.file.arrayBuffer()), 'x');
  expect([...back.all()].find((n) => n.cls === 'Decal')!.props).toMatchObject({ TextureContent: { v: { uri: 'rbxassetid://777' } } });
  expect(doc.children(part.id)[0]!.props.Texture!.v).toBe('studior://asset/pic1');
  expect(JSON.parse((await env.store.get('log'))!)).toMatchObject([{ op: 'uploadAsset', status: 200 }, { op: 'uploadPlace', params: { place: '2002' }, status: 200 }]);
});
test('an Animation that points at a clip in the project gets that clip uploaded once', async () => {
  const rb = fakeRoblox(), env = serverEnv({ fetch: rb.send }), b = browser(env), doc = newPlace('Dance');
  await b.client.signIn(env.passcode); await b.client.saveKey(KEY);
  const rig = humanoid15(doc, doc.service('Workspace')!.id, 'Rig', [0, 3, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], { skin: [1, 1, 1], shirt: [1, 1, 1], legs: [1, 1, 1] }), clip = addPreset(doc, 'Wave', jointsOf(doc, rig)), anim = doc.create('Animation', doc.service('ReplicatedStorage')!.id, { props: { AnimationId: pv('ContentId', 'studior://clip/Wave') } });
  const go = () => publishPlace({ client: b.client, doc, user: '42', place: '2002', publish: true, assets: [], saveAsset: async () => {}, onStep: () => {}, wait: async () => {} }), ups = () => rb.hits.filter((h) => h.url.pathname === '/assets/v1/assets') as { body: unknown }[];
  await go(); await go();
  expect(ups()).toHaveLength(1);
  const up = ups()[0]!.body as { request: object; file: File }, model = new SceneDoc();
  expect(up.request).toMatchObject({ assetType: 'Animation', displayName: 'Wave' });
  expect(up.file.type).toBe('model/x-rbxm');
  importModel(model, new Uint8Array(await up.file.arrayBuffer()), 'root');
  expect(model.children('root').map((n) => [n.cls, n.children.length])).toEqual([['KeyframeSequence', 7]]);
  const sent = rb.hits.findLast((h) => h.method === 'PATCH')!.body as { file: File }, back = new SceneDoc();
  importPlace(back, new Uint8Array(await sent.file.arrayBuffer()), 'x');
  expect([...back.all()].find((n) => n.cls === 'Animation')!.props.AnimationContent!.v).toEqual({ uri: 'rbxassetid://777' });
  expect(doc.need(anim).props.AnimationId!.v).toBe('studior://clip/Wave');
  // Changing the clip means Roblox needs the new one.
  doc.transact('x', () => doc.setProp(clip, 'Loop', pv('bool', true)));
  await go();
  expect(ups()).toHaveLength(2);
});
test('saving without publishing, history and rollback', async () => {
  const rb = fakeRoblox(), env = serverEnv({ fetch: rb.send }), b = browser(env);
  await b.client.signIn(env.passcode); await b.client.saveKey(KEY);
  const r = await publishPlace({ client: b.client, doc: newPlace('S'), user: '42', place: '2002', publish: false, assets: [], saveAsset: async () => {}, onStep: () => {}, wait: async () => {} });
  expect(r.published).toBe(false);
  expect(await b.client.history('2002')).toEqual([{ version: '7', title: '', published: true, at: '2026-12-20T10:00:00Z', type: 'Published' }, { version: '6', title: '', published: false, at: '2026-12-19T10:00:00Z', type: 'Saved' }]);
  await b.client.rollback('2002', '6');
  expect(rb.hits.at(-1)!.body).toEqual({ assetVersion: 'assets/2002/versions/6' });
});
test('failures say what happened and what to do', async () => {
  const j = (v: unknown, s: number) => new Response(JSON.stringify(v), { status: s });
  let mode = '';
  const rb = fakeRoblox((h) => (h.method !== 'PATCH' ? undefined : mode === '403' ? j({ code: 'PERMISSION_DENIED', message: 'Insufficient permissions' }, 403) : mode === '409' ? j({ message: 'Place is being edited' }, 409) : mode === '500' ? new Response('<html>oops</html>', { status: 500 }) : undefined)), env = serverEnv({ fetch: rb.send }), b = browser(env);
  await b.client.signIn(env.passcode); await b.client.saveKey(KEY);
  const go = () => publishPlace({ client: b.client, doc: newPlace('S'), user: '42', place: '2002', publish: true, assets: [], saveAsset: async () => {}, onStep: () => {}, wait: async () => {} });
  mode = '403'; await expect(go()).rejects.toMatchObject({ message: 'Roblox answered 403: Insufficient permissions', hint: expect.stringContaining('universe-places:write') });
  mode = '409'; await expect(go()).rejects.toMatchObject({ hint: expect.stringContaining('Studio') });
  mode = '500'; await expect(go()).rejects.toMatchObject({ status: 502, hint: expect.stringContaining('Roblox\'s side') });
  const none = new RobloxClient('', '', async () => new Response('<!doctype html>', { status: 200 }));
  await expect(none.health()).rejects.toMatchObject({ status: 404 });
});
test('signing in with Roblox: state and PKCE are checked, tokens stay on the server and refresh once', async () => {
  let now = 1e12;
  const rb = fakeRoblox(), env = serverEnv({ fetch: rb.send, oauth: { clientId: 'app1', clientSecret: 's3cret' }, now: () => now }), b = browser(env);
  // Passes expire by the real clock, so sign in with it.
  now = Date.now();
  await b.client.signIn(env.passcode);
  const u = new URL((await b.client.oauthUrl()).url), back = (state: string) => handle(new Request(`${SITE}/api/roblox/oauth/callback?code=abc&state=${state}`), env);
  expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  expect((await back('wrong')).status).toBe(400);
  const again = new URL((await b.client.oauthUrl()).url);
  expect((await back(again.searchParams.get('state')!)).status).toBe(200);
  expect((await back(again.searchParams.get('state')!)).status).toBe(400);
  expect((await b.client.account()).oauth).toMatchObject({ user: '42', name: 'builder' });
  await b.client.call('operation', { operation: 'op-image' });
  expect(rb.hits.at(-1)!.headers.get('authorization')).toMatch(/^Bearer access-/);
  now += 20 * 60_000;
  const before = rb.hits.length;
  await b.client.call('operation', { operation: 'op-image' }); await b.client.call('operation', { operation: 'op-image' });
  expect(rb.hits.slice(before).filter((h) => h.url.pathname === '/oauth/v1/token')).toHaveLength(1);
  expect(b.seen.join()).not.toMatch(/access-\d|refresh-\d|s3cret/);
});
test('AI keys: kept on the server, added to requests there, streamed back', async () => {
  const seen: Request[] = [], env = serverEnv({ fetch: async (i, init) => { seen.push(new Request(String(i), init)); return new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }); } }), b = browser(env);
  await b.client.signIn(env.passcode);
  for (const url of ['http://api.example.com/v1', 'http://169.254.169.254/latest', 'https://localhost/v1', 'https://user:pw@x.com']) await expect(b.client.saveAiService({ name: 'bad', url, key: 'k' })).rejects.toThrow();
  expect(await b.client.saveAiService({ name: 'openai', url: 'https://api.example.com/v1', key: 'sk-test-12345678' })).toMatchObject({ hint: 'ends in 5678' });
  const { openAiProvider } = await import('@/ai/providers/http'), real = globalThis.fetch;
  globalThis.fetch = async (i, init) => handle(new Request(new URL(String(i), SITE), { ...init, headers: { ...(init?.headers as Record<string, string>), cookie: b.cookie() } } as RequestInit), env);
  try { expect((await openAiProvider({ name: 'S', url: `${SITE}/api/ai/openai` }, b.client.headers()).chat({ model: 'm', messages: [{ role: 'user', content: 'x' }] })).text).toBe('hi'); } finally { globalThis.fetch = real; }
  expect(seen[0]!.url).toBe('https://api.example.com/v1/chat/completions');
  expect(seen[0]!.headers.get('authorization')).toBe('Bearer sk-test-12345678');
  expect(b.seen.join()).not.toContain('sk-test-12345678');
});
test('a model on the same computer is reached through the server, only when its owner turned that on', async () => {
  const seen: Request[] = [], env = serverEnv({ localAi: true, fetch: async (i, init) => { seen.push(new Request(String(i), init)); return Response.json({ data: [{ id: 'qwen3' }] }); } }), b = browser(env);
  await b.client.signIn(env.passcode);
  await b.client.saveAiService({ name: 'mac', url: 'http://localhost:11434/v1', key: '' });
  const r = await handle(new Request(`${SITE}/api/ai/mac/models`, { headers: { cookie: b.cookie(), 'x-studior': '1' } }), env);
  expect([r.status, await r.json(), seen[0]!.url, seen[0]!.headers.get('authorization')]).toEqual([200, { data: [{ id: 'qwen3' }] }, 'http://localhost:11434/v1/models', null]);
});
test('the real-engine check runs as Luau, and its comparison finds what is missing', async () => {
  const rb = fakeRoblox(), env = serverEnv({ fetch: rb.send }), b = browser(env), doc = newPlace('E');
  await b.client.signIn(env.passcode); await b.client.saveKey(KEY);
  expect(await b.client.runInRoblox('1001', '2002', '7', ENGINE_CHECK, async () => {})).toMatchObject({ state: 'COMPLETE', logs: ['hello'] });
  // The script itself is run here in StudioR's preview, which is the nearest thing to the engine available without an account.
  doc.create('ModuleScript', doc.service('ReplicatedStorage')!.id, { name: 'Bad', props: { Source: pv('ProtectedString', 'error("no")') } });
  doc.create('Script', doc.service('ServerScriptService')!.id, { props: { Source: pv('ProtectedString', `local r = (function()\n${ENGINE_CHECK}\nend)()\nprint("RESULT" .. game:GetService("HttpService"):JSONEncode(r))`) } });
  const { lines } = await play(doc, 0.5, true), out = JSON.parse(lines.find((l) => l.text.startsWith('RESULT'))!.text.slice(6)) as { counts: Record<string, { total: number; classes: Record<string, number> }> };
  const good = compareWithEngine(doc, out, '7');
  expect(good.differences).toEqual([]);
  expect(good.broken[0]).toContain('ReplicatedStorage.Bad');
  delete out.counts.Workspace!.classes.SpawnLocation;
  expect(compareWithEngine(doc, out, '7').differences).toEqual(['Workspace: sent 1 SpawnLocation, Roblox has 0']);
});
