import { expect, test } from 'vitest';
import { fillPath, KEY_SETS, keyPageLink, OPERATIONS } from '@/roblox/operations';
import official from '../fixtures/roblox-cloud/operations.json';

const list = Object.entries(OPERATIONS), docs = official.operations as unknown as Record<string, { stability: string | null; scopes: string[]; apiKey: boolean; anonymous: boolean; body: string[] } | null>;
test.each(list)('%s exists in Roblox\'s own API description, with these permissions', (name, op) => {
  const d = docs[name];
  expect(d).toBeTruthy();
  expect(op.scopes.filter((s) => d!.scopes.length && !d!.scopes.includes(s))).toEqual([]);
  if (d!.stability) expect(op.stability).toBe(d!.stability);
  // Whatever Roblox describes as needing a key is sent with one, and nothing else is.
  expect(d!.apiKey).toBe(op.scopes.length > 0 || (op as { keyed?: true }).keyed === true);
  if (!d!.apiKey) expect(d!.anonymous).toBe(true);
  if ((op as { body?: string }).body === 'file') expect(d!.body).toContain('multipart/form-data');
});
test('ids cannot change the address', () => {
  expect(fillPath('/a/{universe}/b/{entry}', { universe: '12', entry: 'player/../x?y' })).toBe('/a/12/b/player%2F..%2Fx%3Fy');
  for (const universe of ['12/../3', '', 'x', '1?a=b']) expect(() => fillPath('/a/{universe}', { universe })).toThrow();
  expect(() => fillPath('/a/{entry}', { entry: '..' })).toThrow();
});
test('the key page link follows Roblox\'s format and asks for exactly the listed permissions', () => {
  const u = new URL(keyPageLink(['publish', 'assets']));
  expect(u.origin + u.pathname).toBe('https://create.roblox.com/dashboard/credentials');
  expect(u.searchParams.get('prefill')).toBe('1');
  expect(u.searchParams.getAll('scope')).toEqual(['universe-places::write', 'universe::publish,write', 'universe.place::read', 'asset::read,write']);
  expect(new URL(keyPageLink(['publish', 'assets', 'check'], '1001')).searchParams.getAll('scope')).toEqual(['universe-places:1001:write', 'universe:1001:publish,write', 'universe.place:1001:read', 'asset:U:read,write', 'universe.place.luau-execution-session:1001:read,write']);
  expect(keyPageLink(Object.keys(KEY_SETS) as (keyof typeof KEY_SETS)[]).length).toBeLessThan(4096);
  const offered = new Set(Object.values(KEY_SETS).flatMap((k) => Object.entries(k.scopes).flatMap(([s, ops]) => (ops as readonly string[]).map((o) => `${s}:${o}`))));
  const needed = new Set(list.flatMap(([, o]) => o.scopes as readonly string[]));
  expect([...needed].filter((s) => !offered.has(s))).toEqual(['universe.place:write', 'universe-datastores.objects:update']);
});
