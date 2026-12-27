import { expect, type Page, test } from 'playwright/test';
import { flat } from './flat';

/** The Publish screen against a stand-in server, following the first real set-up on 2026-12-27. */
test.use({ serviceWorkers: 'block' });
test.beforeEach(({ page }) => flat(page));
async function server(page: Page, universes: string[]) {
  const calls: string[] = [];
  let open = false, key = false;
  await page.route('**/api/**', async (r) => {
    const path = new URL(r.request().url()).pathname.replace(/^.*\/api/, ''), json = (v: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(v) });
    calls.push(path);
    if (path === '/health') return json({ ok: true, app: 'studior', oauth: false });
    if (path === '/session') { open = true; return json({ ok: true }); }
    if (!open) return json({ error: 'Sign in to this server first' }, 401);
    if (path === '/roblox/key') { key = true; return json({ ok: true }); }
    if (path === '/roblox/account') return json({ key: key ? { name: 'StudioR', user: '42', scopes: ['universe-places:write', 'universe:publish', 'universe:write', 'universe.place:read'], universes, expires: null } : null, oauth: null, oauthReady: false });
    if (path === '/roblox/call/experiences') return json({ data: [], nextPageCursor: null });
    if (path === '/roblox/call/universe') return json({ displayName: 'Private Test', rootPlace: 'universes/1001/places/2002' });
    if (path === '/roblox/call/places') return json({ error: 'Roblox answered 401' }, 401);
    if (path === '/roblox/call/history') return json({ placeVersions: [] });
    return json({ error: `not faked: ${path}` }, 404);
  });
  return calls;
}
async function connect(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Publish' }).click();
  // Both buttons work before anything is typed, so password managers can use them.
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toBeEnabled();
  await page.getByLabel('Server passcode').fill('open-sesame-9');
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeEnabled();
  const link = () => page.getByRole('link', { name: /key page/ }).getAttribute('href').then((h) => new URL(h!).searchParams.getAll('scope'));
  expect((await link())[0]).toBe('universe-places::write');
  await page.getByLabel('Experience to limit the key to').fill('https://create.roblox.com/dashboard/creations/experiences/1001/overview');
  expect((await link())[0]).toBe('universe-places:1001:write');
  await page.getByLabel('Roblox API key').fill('fake-roblox-key-for-tests-0123456789');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByText('Where should it go?')).toBeVisible();
}
test('a key limited to one private experience offers that experience, and nothing it cannot do @small', async ({ page }) => {
  await server(page, ['1001']);
  await connect(page);
  await expect(page.getByRole('button', { name: 'Make a new one' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Private Test' }).click();
  await expect(page.getByRole('button', { name: 'Save to Roblox, not live' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
test('a key for every experience can make a new one, and its button fits @small', async ({ page }) => {
  await server(page, ['*']);
  await connect(page);
  const b = page.getByRole('button', { name: 'Make a new one' });
  expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});
test('a server without its secrets says what is missing @small', async ({ page }) => {
  await page.route('**/api/**', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"This server is not set up yet"}' }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('not set up yet')).toBeVisible();
});
