import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test } from 'playwright/test';
import { flat } from './flat';

/**
 * Serves the built site the way Cloudflare's static assets do: /index.html answers with a redirect to /.
 * vite preview and server/node.ts do not, which is how a site that opened once and never again got released.
 */
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const built = readFileSync('dist/sw.js', 'utf8'), files = /FILES = (\[.*?\]), NAME/.exec(built)![1]!;
/** The worker as first released, filled in as the build did. */
const first = readFileSync('tests/fixtures/sw-first-release.js', 'utf8').replace("'dev'", '"first"').replace('[/* files */]', files);
let srv: Server, url: string, worker: string, down: boolean;
test.beforeEach(async ({ page }) => {
  await flat(page);
  worker = built; down = false;
  srv = createServer((q, r) => {
    const path = decodeURIComponent(new URL(q.url!, 'http://x').pathname);
    if (down) { r.destroy(); return; }
    if (path === '/index.html') { r.writeHead(307, { location: '/' }).end(); return; }
    if (path === '/sw.js') { r.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-cache' }).end(worker); return; }
    const file = join('dist', path === '/' ? 'index.html' : path);
    if (!existsSync(file)) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`;
});
test.afterEach(() => { srv.closeAllConnections(); srv.close(); });

const ready = async (page: import('playwright/test').Page) => { await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible(); };
const controlled = (page: import('playwright/test').Page) => page.waitForFunction(() => !!navigator.serviceWorker.controller);

test('opens again after the first visit, and with no connection @small', async ({ page }) => {
  await page.goto(url); await ready(page); await controlled(page);
  await page.goto(url); await ready(page);
  down = true;
  await page.goto(url); await ready(page);
});
test('a device stuck on the first release opens again by itself @small', async ({ page }) => {
  worker = first;
  await page.goto(url); await ready(page); await controlled(page);
  await page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name: 'Insert' }).click();
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await expect(page.goto(url), 'the first release fails here, or this test proves nothing').rejects.toThrow();
  worker = built;
  await expect(async () => { await page.goto(url, { timeout: 5000 }); await ready(page); }).toPass({ timeout: 30_000, intervals: [1000] });
  // The game made before it got stuck is still there.
  const panels = page.getByRole('navigation', { name: 'Panels' });
  if (await panels.getByRole('button', { name: 'Explorer' }).count()) await panels.getByRole('button', { name: 'Explorer' }).click();
  await page.getByLabel('Search the project').fill('Part');
  await expect(page.getByRole('treeitem', { name: /^Part/ })).toBeVisible();
});
