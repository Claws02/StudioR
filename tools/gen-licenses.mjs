// Writes docs/LICENSES.md from what is installed. Run: node tools/gen-licenses.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages, root = lock[''], shipped = [], dev = [];
for (const [path, p] of Object.entries(lock)) {
  if (!path.startsWith('node_modules/') || (p.optional && !existsSync(path))) continue;
  const name = path.split('node_modules/').pop(), j = existsSync(`${path}/package.json`) ? JSON.parse(readFileSync(`${path}/package.json`, 'utf8')) : {}, license = p.license ?? (typeof j.license === 'string' ? j.license : j.license?.type) ?? 'see package';
  (p.dev || p.devOptional ? dev : shipped).push({ name, version: p.version, license, direct: name in { ...root.dependencies, ...root.devDependencies } });
}
const bad = [...shipped, ...dev].filter((p) => !/MIT|ISC|BSD|Apache|OFL|0BSD|MPL-2\.0|CC0|CC-BY|Unlicense|Python|BlueOak|Zlib/i.test(p.license));
if (bad.length) { console.error('Check these licenses by hand:', bad); process.exitCode = 1; }
const by = (l) => l.sort((a, b) => a.name.localeCompare(b.name)), rows = (l) => by(l).map((p) => `| ${p.name} | ${p.version} | ${p.license} |`).join('\n');
const count = {}; for (const p of dev.filter((d) => !d.direct)) count[p.license] = (count[p.license] ?? 0) + 1;
writeFileSync('docs/LICENSES.md', `<!-- Written by tools/gen-licenses.mjs. Run it after changing a dependency. -->
# Third-party components

StudioR's own code is [MIT](../LICENSE). Nothing here needs a payment, an account or a subscription.

## Copied into this repository

| Component | Where | License |
|---|---|---|
| [Luau](https://github.com/luau-lang/luau) (VM, compiler, type checker, autocomplete), built to WebAssembly by \`native/luau/build.sh\` | \`src/luau-wasm\` | MIT, © 2019-2026 Roblox Corporation, © 1994-2019 Lua.org, PUC-Rio |
| [Roblox creator documentation](https://github.com/Roblox/creator-docs): class, member and enum descriptions, shortened | \`public/reference\` | CC-BY-4.0, © Roblox Corporation |
| Class and property database, derived from [rbx-dom](https://github.com/rojo-rbx/rbx-dom)'s reflection data | \`src/scene/reflection/data.json\` | MIT, © Lucien Greathouse and contributors |
| Roblox files used as test fixtures, from [rbx-test-files](https://github.com/rojo-rbx/rbx-test-files) | \`tests/fixtures\` | MIT, see \`tests/fixtures/LICENSE.txt\` |

Roblox is a trademark of Roblox Corporation. StudioR draws its own textures, characters and models and ships no Roblox artwork.

## Shipped in the built app

| Package | Version | License |
|---|---|---|
${rows(shipped)}

StyLua is MPL-2.0: it is used unmodified, and its source is at [github.com/JohnnyMorganz/StyLua](https://github.com/JohnnyMorganz/StyLua). Rapier is Apache-2.0. IBM Plex is under the SIL Open Font License.

## Used only to build and test

| Package | Version | License |
|---|---|---|
${rows(dev.filter((d) => d.direct))}

They bring ${dev.filter((d) => !d.direct).length} more packages: ${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${n} ${l}`).join(', ')}. The independent file check in \`tests/rbx-dom-check\` uses rbx-dom's Rust crates (MIT).
`);
