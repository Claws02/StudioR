// Publishes a place file from any computer or from a GitHub Action, with no StudioR server:
//   ROBLOX_API_KEY=... node tools/publish-place.mjs game.rbxl <placeId> [--save-only]
// Uses the calls in Roblox's guide "Publish places with API keys": create.roblox.com/docs/cloud/guides/usage-place-publishing
import { readFileSync } from 'node:fs';

const [file, place, flag] = process.argv.slice(2), key = process.env.ROBLOX_API_KEY, base = process.env.ROBLOX_API_BASE ?? 'https://apis.roblox.com', published = flag !== '--save-only';
if (!file || !/^\d+$/.test(place ?? '') || !key) { console.error('Usage: ROBLOX_API_KEY=... node tools/publish-place.mjs game.rbxl <placeId> [--save-only]'); process.exit(2); }
const headers = { 'x-api-key': key }, form = new FormData();
form.set('request', JSON.stringify({ assetId: Number(place), assetType: 'Place', published }));
form.set('fileContent', new Blob([readFileSync(file)], { type: file.endsWith('x') ? 'application/xml' : 'application/octet-stream' }), file.split('/').pop());
const answer = async (r) => { const t = await r.text(); if (!r.ok) { console.error(`Roblox answered ${r.status}: ${t.slice(0, 400)}`); process.exit(1); } return JSON.parse(t); };
let op = await answer(await fetch(`${base}/assets/v1/assets/${place}`, { method: 'PATCH', headers, body: form }));
const id = op.operationId ?? op.path?.split('/').pop();
for (let i = 0; !op.done && i < 60; i++) { await new Promise((ok) => setTimeout(ok, Number(process.env.POLL_MS ?? 2000))); op = await answer(await fetch(`${base}/assets/v1/operations/${id}`, { headers })); }
if (!op.done || op.error) { console.error(op.error?.message ?? 'Roblox had not finished after two minutes. Look at the version history before trying again.'); process.exit(1); }
if (published && op.response?.isPublished === false) { console.error(`Version ${op.response.revisionId} was saved but not published. The key may lack universe:publish.`); process.exit(1); }
console.log(`Version ${op.response?.revisionId ?? '?'} is ${published ? 'live' : 'saved'}`);
