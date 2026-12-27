/**
 * Every Roblox web request StudioR can make, and nothing else. The server refuses anything that is not in this list.
 * Paths, scopes and stability come from Roblox's OpenAPI file in github.com/Roblox/creator-docs; tests/unit/operations.test.ts checks them against it.
 */
export interface Operation {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  host: 'apis.roblox.com' | 'games.roblox.com' | 'develop.roblox.com';
  path: string;
  /** Permissions an API key needs. */
  scopes: string[];
  /** Needs no permission, but still a key: without one, Roblox refuses even the owner of a private experience. */
  keyed?: true;
  /** read: looks only. write: changes something on Roblox. publish: players see the result. */
  risk: 'read' | 'write' | 'publish';
  stability: 'STABLE' | 'BETA' | 'EXPERIMENTAL';
  body?: 'json' | 'file';
  does: string;
}
const cloud = (method: Operation['method'], path: string, scopes: string[], risk: Operation['risk'], stability: Operation['stability'], does: string, body?: 'json' | 'file'): Operation => ({ method, host: 'apis.roblox.com', path, scopes, risk, stability, does, ...(body ? { body } : {}) });
const place = '/cloud/v2/universes/{universe}/places/{place}', store = '/cloud/v2/universes/{universe}/data-stores/{store}';
export const OPERATIONS = {
  experiences: { method: 'GET', host: 'games.roblox.com', path: '/v2/users/{user}/games', scopes: [], risk: 'read', stability: 'EXPERIMENTAL', does: 'Lists the public experiences of the connected account' },
  groupExperiences: { method: 'GET', host: 'games.roblox.com', path: '/v2/groups/{group}/games', scopes: [], risk: 'read', stability: 'EXPERIMENTAL', does: 'Lists a group\'s experiences' },
  places: { method: 'GET', host: 'develop.roblox.com', path: '/v1/universes/{universe}/places', scopes: [], risk: 'read', stability: 'EXPERIMENTAL', does: 'Lists the places in an experience' },
  universe: { ...cloud('GET', '/cloud/v2/universes/{universe}', [], 'read', 'STABLE', 'Reads an experience\'s name and settings'), keyed: true },
  universeUpdate: cloud('PATCH', '/cloud/v2/universes/{universe}', ['universe:write'], 'write', 'STABLE', 'Changes experience settings', 'json'),
  placeInfo: { ...cloud('GET', place, [], 'read', 'STABLE', 'Reads a place\'s name and description'), keyed: true },
  placeUpdate: cloud('PATCH', place, ['universe.place:write'], 'write', 'STABLE', 'Changes a place\'s name or description', 'json'),
  createExperience: cloud('POST', '/universes/v1/universes/create', ['universe:write'], 'write', 'EXPERIMENTAL', 'Makes a new experience', 'json'),
  uploadPlace: cloud('PATCH', '/assets/v1/assets/{place}', ['universe-places:write', 'universe:publish'], 'publish', 'BETA', 'Uploads the place file, and publishes it when asked', 'file'),
  uploadAsset: cloud('POST', '/assets/v1/assets', ['asset:write'], 'write', 'BETA', 'Uploads a picture, model or sound', 'file'),
  operation: cloud('GET', '/assets/v1/operations/{operation}', ['asset:write', 'universe-places:write', 'universe:publish'], 'read', 'BETA', 'Asks whether an upload has finished (any one of these permissions is enough)'),
  history: cloud('GET', '/place-version-history-api/v1/{place}/history', ['universe.place:read'], 'read', 'EXPERIMENTAL', 'Lists saved and published versions'),
  rollback: cloud('POST', '/assets/v1/assets/{place}/versions:rollback', ['asset:write', 'universe-places:write'], 'publish', 'BETA', 'Puts an earlier version back', 'json'),
  restart: cloud('POST', '/cloud/v2/universes/{universe}:restartServers', ['universe:write'], 'publish', 'STABLE', 'Restarts servers so players get the new version', 'json'),
  runLuau: cloud('POST', `${place}/versions/{version}/luau-execution-session-tasks`, ['universe.place.luau-execution-session:write'], 'write', 'STABLE', 'Runs a check inside the real Roblox engine', 'json'),
  luauTask: cloud('GET', `${place}/versions/{version}/luau-execution-sessions/{session}/tasks/{task}`, ['universe.place.luau-execution-session:read', 'universe.place.luau-execution-session:write'], 'read', 'STABLE', 'Reads the result of that check'),
  luauLogs: cloud('GET', `${place}/versions/{version}/luau-execution-sessions/{session}/tasks/{task}/logs`, ['universe.place.luau-execution-session:read', 'universe.place.luau-execution-session:write'], 'read', 'STABLE', 'Reads what the check printed'),
  dataStores: cloud('GET', '/cloud/v2/universes/{universe}/data-stores', ['universe-datastores.control:list'], 'read', 'STABLE', 'Lists data stores'),
  dataEntries: cloud('GET', `${store}/entries`, ['universe-datastores.objects:list'], 'read', 'STABLE', 'Lists the keys in a data store'),
  dataEntry: cloud('GET', `${store}/entries/{entry}`, ['universe-datastores.objects:read'], 'read', 'STABLE', 'Reads one saved value'),
  dataEntryUpdate: cloud('PATCH', `${store}/entries/{entry}`, ['universe-datastores.objects:update'], 'write', 'STABLE', 'Changes one saved value', 'json'),
  message: cloud('POST', '/cloud/v2/universes/{universe}:publishMessage', ['universe-messaging-service:publish'], 'publish', 'STABLE', 'Sends a message to running servers', 'json'),
} as const satisfies Record<string, Operation>;
export type OperationName = keyof typeof OPERATIONS;
/** Query options each request may carry. */
export const QUERY = new Set(['limit', 'cursor', 'accessFilter', 'sortOrder', 'maxPageSize', 'pageToken', 'pageSize', 'isPublished', 'filter', 'updateMask', 'groupId', 'view', 'allowMissing']);

/** Fills a path. Every value is checked and encoded, so nothing can climb out of its place in the address. */
export function fillPath(path: string, params: Record<string, unknown>): string {
  return path.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = params[k];
    if (v === undefined || v === null || v === '') throw new Error(`${k} is missing`);
    const s = String(v);
    if (['user', 'group', 'universe', 'place', 'version'].includes(k) && !/^\d{1,20}$/.test(s)) throw new Error(`${k} must be a number`);
    if (s.length > 200 || s === '.' || s === '..') throw new Error(`${k} is not valid`);
    return encodeURIComponent(s);
  });
}

/** What to ask for on the key, grouped the way Roblox's key page shows it. */
export const KEY_SETS = {
  publish: { title: 'Publish and keep versions', scopes: { 'universe-places': ['write'], universe: ['publish', 'write'], 'universe.place': ['read'] } },
  assets: { title: 'Upload pictures, and undo versions', scopes: { asset: ['read', 'write'] } },
  check: { title: 'Check the game inside the real engine', scopes: { 'universe.place.luau-execution-session': ['read', 'write'] } },
  data: { title: 'Look at saved data', scopes: { 'universe-datastores.control': ['list'], 'universe-datastores.objects': ['list', 'read'] } },
  live: { title: 'Message running servers', scopes: { 'universe-messaging-service': ['publish'] } },
} as const;
export type KeySet = keyof typeof KEY_SETS;
/**
 * Roblox's own key page with the permissions already filled in. The person still names and makes the key there.
 * With an experience, the key reaches that one only. Without, the person picks on Roblox's page.
 */
export function keyPageLink(sets: KeySet[], universe = ''): string {
  const u = new URL('https://create.roblox.com/dashboard/credentials');
  u.searchParams.set('prefill', '1');
  for (const s of sets) for (const [scope, ops] of Object.entries(KEY_SETS[s].scopes)) u.searchParams.append('scope', `${scope}:${!universe ? '' : scope === 'asset' ? 'U' : universe}:${(ops as readonly string[]).join(',')}`);
  return u.toString();
}
