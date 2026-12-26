// Writes docs/roblox/permissions.md from the list the server enforces. Refresh: npx vitest run tests/compatibility -u
import { expect, test } from 'vitest';
import { OPERATIONS, type Operation } from '@/roblox/operations';

test('the permissions document lists every request StudioR can make', async () => {
  const rows = Object.values(OPERATIONS as Record<string, Operation>).map((o) => `| ${o.does} | \`${o.method} ${o.host === 'apis.roblox.com' ? '' : o.host}${o.path}\` | ${o.scopes.map((s) => `\`${s}\``).join(', ') || 'none'} | ${o.risk} | ${o.stability.toLowerCase()} |`);
  await expect(`<!-- Written by tests/compatibility/permissions.test.ts. Refresh with: npx vitest run tests/compatibility -u -->
# Every Roblox request and permission

The server refuses anything that is not in this table. Paths, permissions and stability are checked against Roblox's own OpenAPI file by \`tests/unit/operations.test.ts\`. Addresses are on \`apis.roblox.com\` unless another host is shown.

- **read** only looks, **write** changes something, **publish** is something players see. StudioR asks before every publish, whoever or whatever started it.
- Roblox marks some calls beta or experimental, and may change them. StudioR shows Roblox's own error when that happens.

| What it does | Request | Key permission | Effect | Roblox calls it |
|---|---|---|---|---|
${rows.join('\n')}
`).toMatchFileSnapshot('../../docs/roblox/permissions.md');
});
