# StudioR: notes for coding agents

Open-source, iPad-first editor for Roblox games. TypeScript, React, three.js, Rapier, official Luau in WebAssembly. Read [docs/STATUS.md](docs/STATUS.md) first, then [ARCHITECTURE.md](ARCHITECTURE.md).

## Check your work

```bash
npm run typecheck && npm test
npm run build && npm run test:browser -- --project=chromium   # CHROMIUM_PATH=... to use an installed browser
npx vitest run tests/compatibility -u                          # when the registry, preview or request list changed
```

## Where to look

| Task | Start at |
|---|---|
| A class or property is missing or wrong | `src/scene/reflection`, `tools/gen-reflection.mjs` |
| File reading or writing | `src/scene/serialization`, tests in `tests/serialization` |
| Something scripts call is not emulated | `src/preview/runtime/services.luau`, then `src/scene/compat.ts` |
| Drawing | `src/scene/render/view.ts`, `parts.ts`, `textures.ts` |
| Touch, camera, handles | `src/editor/viewport.ts` |
| AI tools, roles, generation | `src/ai/tools.ts`, `roles.ts`, `generate.ts`, `kits/` |
| Roblox requests | `src/roblox/operations.ts`, `server/app.ts` |

## Rules

- Never invent a Roblox API. Check creator-docs, and add the source to `docs/limits` when something turns out impossible, with a tested alternative.
- Edit projects only through `SceneDoc.transact`. Keep unknown data.
- No secrets in the page, in logs or in this repository.
- Do not write "works in Roblox" unless a person ran it there.
- Do not read `src/scene/reflection/data.json`, `public/reference`, `src/preview/members.json` or `tests/fixtures/roblox-cloud` whole. They are generated and large.
- End a session by updating `docs/STATUS.md`, `docs/LOG.md` and `TASKS.md`.
