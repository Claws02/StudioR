import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

/** Runs the command against a local stand-in that answers in the documented shapes. */
async function run(published: boolean, args: string[], key = 'k-123') {
  const seen: { method?: string | undefined; url?: string | undefined; key: unknown; body: string }[] = [];
  let polls = 0;
  const srv = createServer((q, r) => { let body = ''; q.setEncoding('latin1').on('data', (d: string) => (body += d)).on('end', () => { seen.push({ method: q.method, url: q.url, key: q.headers['x-api-key'], body }); r.setHeader('content-type', 'application/json'); if (q.headers['x-api-key'] !== 'k-123') { r.writeHead(401).end('{"message":"Invalid API key"}'); return; } r.end(JSON.stringify(q.method === 'PATCH' ? { path: 'operations/abc', operationId: 'abc', done: false } : ++polls < 2 ? { path: 'operations/abc', done: false } : { path: 'operations/abc', done: true, response: { revisionId: '9', isPublished: published } })); }); });
  await new Promise<void>((ok) => srv.listen(0, ok));
  const file = join(mkdtempSync(join(tmpdir(), 'studior-')), 'game.rbxl');
  writeFileSync(file, '<roblox!fake');
  const out = await new Promise<{ code: number; text: string }>((ok) => execFile(process.execPath, ['tools/publish-place.mjs', file, '2002', ...args], { env: { ...process.env, ROBLOX_API_KEY: key, ROBLOX_API_BASE: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, POLL_MS: '5', HTTP_PROXY: '', http_proxy: '' } }, (e, a, b) => ok({ code: e ? Number(e.code) : 0, text: a + b })));
  srv.close();
  return { ...out, seen };
}
test('the command publishes with the documented request, and fails loudly', async () => {
  const good = await run(true, []);
  expect(good).toMatchObject({ code: 0, text: 'Version 9 is live\n' });
  expect(good.seen.map((s) => `${s.method} ${s.url}`)).toEqual(['PATCH /assets/v1/assets/2002', 'GET /assets/v1/operations/abc', 'GET /assets/v1/operations/abc']);
  expect(good.seen[0]!.body).toContain('{"assetId":2002,"assetType":"Place","published":true}');
  expect(good.seen[0]!.body).toContain('<roblox!fake');
  expect(await run(false, [])).toMatchObject({ code: 1, text: expect.stringContaining('universe:publish') });
  expect(await run(true, [], 'wrong')).toMatchObject({ code: 1, text: expect.stringContaining('401') });
});
