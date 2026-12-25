# Developing StudioR

```bash
npm ci
npm run dev                     # http://localhost:5173, and your iPad on the same Wi-Fi
npm run typecheck && npm test   # about 30 seconds
npm run build && npx playwright install chromium && npm run test:browser -- --project=chromium
```

| Command | What for |
|---|---|
| `npx vitest run tests/compatibility -u` | Rewrites the generated documents after a change to the registry, the preview or the Roblox requests |
| `cargo build --manifest-path tests/rbx-dom-check/Cargo.toml` | Builds the independent file checker. Its 58 tests are skipped without it |
| `native/luau/build.sh <luau checkout>` | Rebuilds the two WebAssembly modules. Needs Emscripten. The commit is in `native/luau/LUAU_COMMIT` |
| `node tools/gen-api.mjs <creator-docs checkout>` | Refreshes the API reference and type definitions |
| `node tools/gen-reflection.mjs <rbx-dom database.json>` | Refreshes the class database |
| `node tools/gen-cloud-fixture.mjs <creator-docs checkout>` | Refreshes the copy of Roblox's OpenAPI file that the tests compare with |
| `node tools/gen-licenses.mjs` | Refreshes [LICENSES.md](../LICENSES.md) |

## Rules

- Every change to a project goes through `SceneDoc.transact`, so it can be undone, saved and seen by the AI's log.
- Never drop something Roblox wrote. An unknown class or property is kept word for word.
- A web request to Roblox needs an entry in `src/roblox/operations.ts`, and the OpenAPI test must agree with it.
- No key, token or passcode in browser storage, in a URL or in a log.
- Say what was tested. "Works in Roblox" may only be written after someone ran it in Roblox.

Where things are: [ARCHITECTURE.md](../../ARCHITECTURE.md). Contributions are welcome through pull requests, under the MIT license.
