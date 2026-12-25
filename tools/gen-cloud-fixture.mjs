// Copies the parts of Roblox's OpenAPI file that StudioR relies on into a small fixture, so tests can check src/roblox/operations.ts against it.
// Usage: node tools/gen-cloud-fixture.mjs <creator-docs checkout>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OPERATIONS } from '../src/roblox/operations.ts';
const repo = process.argv[2], api = JSON.parse(readFileSync(join(repo, 'content/en-us/reference/cloud/openapi.json'), 'utf8')), flat = (p) => p.replace(/\{[^}]+\}/g, '{}').replace(/#.*$/, '');
const out = {};
for (const [name, op] of Object.entries(OPERATIONS)) {
  const hit = Object.entries(api.paths).find(([p, m]) => flat(p) === flat(op.path) && m[op.method.toLowerCase()] && (m[op.method.toLowerCase()].servers?.[0]?.url ?? 'https://apis.roblox.com').includes(op.host));
  if (!hit) { out[name] = null; continue; }
  const o = hit[1][op.method.toLowerCase()];
  out[name] = { path: hit[0], method: op.method, stability: o['x-roblox-stability'] ?? null, scopes: (o['x-roblox-scopes'] ?? []).map((s) => s.name), apiKey: (o.security ?? []).some((s) => 'roblox-api-key' in s), oauth: (o.security ?? []).some((s) => 'roblox-oauth2' in s), anonymous: (o.security ?? []).some((s) => !Object.keys(s).length), body: Object.keys(o.requestBody?.content ?? {}) };
}
writeFileSync(new URL('../tests/fixtures/roblox-cloud/operations.json', import.meta.url), JSON.stringify({ source: 'github.com/Roblox/creator-docs content/en-us/reference/cloud/openapi.json', commit: execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim(), operations: out }, null, 1) + '\n');
