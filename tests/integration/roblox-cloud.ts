import type { Env, Store } from '../../server/app';

/** A stand-in for Roblox's servers, answering in the shapes its documentation gives. It is not Roblox. */
export function memory(): Store & { data: Map<string, string> } { const data = new Map<string, string>(); return { data, get: async (k) => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); }, delete: async (k) => { data.delete(k); } }; }
export const KEY = 'fake-roblox-key-for-tests-0123456789';
export interface Hit { method: string; url: URL; headers: Headers; body: unknown }
export function fakeRoblox(over: (h: Hit) => Response | undefined = () => undefined) {
  const hits: Hit[] = [];
  let version = 6, polls = 0;
  const j = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
  const send: typeof fetch = async (input, init = {}) => {
    const url = new URL(String(input)), h: Hit = { method: init.method ?? 'GET', url, headers: new Headers(init.headers), body: init.body instanceof FormData ? { request: JSON.parse(String(init.body.get('request'))), file: init.body.get('fileContent') } : typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : init.body };
    hits.push(h);
    const special = over(h);
    if (special) return special;
    const p = url.pathname;
    if (p === '/api-keys/v1/introspect') return (h.body as { apiKey: string }).apiKey === KEY ? j({ name: 'StudioR', authorizedUserId: 42, enabled: true, expired: false, expirationTimeUtc: '2027-06-01T00:00:00Z', scopes: [{ name: 'universe-places', operations: ['write'], universeIds: ['1001'] }, { name: 'universe', operations: ['publish'], universeIds: ['1001'] }] }) : j({ message: 'Invalid API key' }, 401);
    if (p === '/v2/users/42/games') return j({ data: [{ id: 1001, name: 'My Game', rootPlace: { id: 2002, type: 'Place' } }], nextPageCursor: null });
    // Roblox's own words to a caller without a key, seen on 2026-12-27.
    if (p.startsWith('/cloud/v2/') && !h.headers.get('x-api-key') && !h.headers.get('authorization')) return j({ errors: [{ code: 0, message: 'Invalid authentication data provided' }] }, 403);
    if (p === '/cloud/v2/universes/1001') return j({ path: 'universes/1001', displayName: 'Private Test', visibility: 'PRIVATE', rootPlace: 'universes/1001/places/2002' });
    if (p === '/v1/universes/1001/places') return j({ data: [{ id: 2002, name: 'Start' }, { id: 2003, name: 'Arena' }] });
    if (p === '/assets/v1/assets/2002' && h.method === 'PATCH') { version++; polls = 0; return j({ path: 'operations/op-place', operationId: 'op-place', done: false }); }
    if (p === '/assets/v1/assets' && h.method === 'POST') return j({ path: 'operations/op-image', operationId: 'op-image', done: false });
    if (p === '/assets/v1/operations/op-place') return ++polls < 3 ? j({ path: 'operations/op-place', done: false }) : j({ path: 'operations/op-place', done: true, response: { assetId: '2002', revisionId: String(version), isPublished: (hits.findLast((x) => x.method === 'PATCH')!.body as { request: { published: boolean } }).request.published } });
    if (p === '/assets/v1/operations/op-image') return j({ path: 'operations/op-image', done: true, response: { assetId: '777', moderationResult: { moderationState: 'MODERATION_STATE_REVIEWING' } } });
    if (p === '/place-version-history-api/v1/2002/history') return j({ hasMore: false, placeVersions: [{ version: '7', isPublished: true, createdTime: '2026-12-20T10:00:00Z', saveType: 'Published' }, { version: '6', isPublished: false, createdTime: '2026-12-19T10:00:00Z', saveType: 'Saved' }] });
    if (p === '/assets/v1/assets/2002/versions:rollback') return j({ path: 'assets/2002/versions/8' });
    if (p === '/oauth/v1/token') return j({ access_token: `access-${hits.length}`, refresh_token: `refresh-${hits.length}`, expires_in: 899, scope: 'openid profile asset:read asset:write', token_type: 'Bearer' });
    if (p === '/oauth/v1/userinfo') return j({ sub: '42', preferred_username: 'builder' });
    if (p === '/oauth/v1/token/revoke') return j({});
    if (p.endsWith('/luau-execution-session-tasks')) return j({ path: 'universes/1001/places/2002/versions/7/luau-execution-sessions/s1/tasks/t1', state: 'PROCESSING' });
    if (p.endsWith('/tasks/t1')) return j({ state: 'COMPLETE', output: { results: [{ counts: {}, broken: [] }] } });
    if (p.endsWith('/tasks/t1/logs')) return j({ luauExecutionSessionTaskLogs: [{ messages: ['hello'] }] });
    return j({ message: `not faked: ${h.method} ${p}` }, 404);
  };
  return { send, hits };
}
export function serverEnv(over: Partial<Env> = {}): Env & { store: ReturnType<typeof memory> } { return { store: memory(), secret: 'test-secret-test-secret-test-secret', passcode: 'open-sesame-9', origins: ['https://studior.example'], localAi: false, fetch: fakeRoblox().send, ...over } as Env & { store: ReturnType<typeof memory> }; }
