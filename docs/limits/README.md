# Limits: what cannot be done, the proof, and what works instead

Each entry gives the limit, the evidence, and the replacement with the test that covers it. **Official** means Roblox, Apple, W3C or the project's own documentation. **Measured** means a test in this repository. Creator-docs references are to [github.com/Roblox/creator-docs](https://github.com/Roblox/creator-docs) at commit `83b1fed` (24 December 2026).

| # | Cannot be done | What works instead | Tested by |
|---|---|---|---|
| 1 | Run Roblox Studio on an iPad | An editor that writes the same files | `tests/serialization` |
| 2 | Run the Roblox engine in a browser | Roblox's own Luau VM plus an emulated engine | `tests/preview` |
| 3 | Keep a Roblox key safely in a web page | A small server you own | `tests/integration/server` |
| 4 | Publish a place through OAuth (undocumented) | A Roblox API key, scoped to one experience | `tests/integration/server` |
| 5 | Test in the real engine from inside the page | Roblox's official Luau execution, then the Roblox app | `tests/integration/server` |
| 6 | Write Studio's terrain format | `Terrain:WriteVoxels` in a script | `tests/preview/terrain` |
| 7 | Show meshes, sounds and animations stored on Roblox | Placeholders that keep the id, and animations made here | `tests/preview/animation` |
| 8 | Cut unions | Original bytes kept, real wedges and parts | `tests/serialization` |
| 9 | Monaco editor on an iPad | CodeMirror with Roblox's own analyser | `tests/browser` |
| 10 | Large AI models on an iPad | A computer on your network, or a small model in the page, or none | `tests/browser`, `tests/ai` |
| 11 | Reach Ollama on `http://` from an `https://` page | Go through your server, or open StudioR from it | `tests/integration/server` |
| 12 | Generate pictures, sounds and meshes with AI for free on an iPad | Drawn materials, built models, your own pictures | `tests/ai/games` |

## 1. Roblox Studio on an iPad

**Proof (official):** Roblox offers Studio "on Windows and Mac" (`studio/setup.md`). There is no iPadOS build and no source to port.

**Instead:** StudioR edits Roblox's own data model and saves `.rbxl`, `.rbxlx`, `.rbxm` and `.rbxmx`. 116 files saved by real Studio versions survive a round trip, and an independent library reads every result.

## 2. The Roblox engine in a browser

**Proof (official):** the engine is closed source. Only its language is open: [luau-lang/luau](https://github.com/luau-lang/luau), MIT. Roblox documents no web version.

**Instead:** Play runs that same Luau, compiled to WebAssembly, as a server and a client, with emulated instances, services, physics and characters. Each gap is named: [preview.md](../compatibility/preview.md), [registry.md](../compatibility/registry.md). Calling something that is missing stops with a clear error.

## 3. API keys in the page

**Proof (reasoning, and the project's own rule):** anything a page can use, any script in that page can read, and browser storage has no secret area. A stolen key can replace your game.

**Instead:** the key is typed once, goes to a server you own, is stored encrypted, and is never sent back. The tests search every answer, header and browser store for it. The server only makes [listed requests](../roblox/permissions.md).

## 4. Publishing through OAuth

**Proof (official, by absence):** the guide *Publish places with API keys* describes keys only. The OpenAPI file lists OAuth permissions for the same call, so it *may* work. **Unverified, so StudioR does not promise it.**

**Instead:** an API key limited to one experience and three permissions, with an expiry date. StudioR opens Roblox's key page with those ticked. OAuth sign-in is there for pictures and settings.

## 5. Testing in the real engine

**Proof:** follows from 2.

**Instead, in two steps.** *Check it in the real engine* sends the version to Roblox's stable **Luau execution** API, which opens it on Roblox's servers, requires every module and counts every object, and StudioR compares that with what it sent. Then *Play it in the Roblox app* opens the place in the official app through the documented start link. The check has no players or graphics, so the app is still the real test.

## 6. Terrain made by Studio

**Proof (measured and official, by absence):** the words `SmoothGrid` and `PhysicsGrid` appear nowhere in creator-docs. Studio stores terrain in those two properties.

**Instead:** Studio's bytes are kept untouched and drawn when recognised (`tests/unit/terrain` refuses unknown bytes rather than guess). Terrain made in StudioR is exported as plain data plus a script that calls the documented `Terrain:WriteVoxels` when the server starts. The test runs that script and compares every voxel. If you later open and save the place in Studio, its terrain becomes ordinary terrain.

## 7. Things stored on Roblox

**Proof (official):** meshes, sounds, pictures, avatars and animations are referred to by id and served by Roblox to signed-in clients that may use them.

**Instead:** the id is always kept, and a plain shape or silence stands in. Pictures from your device are shown here and uploaded when you publish. Animations are made in StudioR and play two ways: with **nothing uploaded**, through a bundled script that sets the documented `Transform` of each joint, or uploaded through Open Cloud's documented Animation type for Roblox's `Animator`.

## 8. Unions

**Proof (official, by absence):** Roblox documents no format for the cut shape inside a `UnionOperation`.

**Instead:** imported unions keep their original bytes and show as a box of the right size. For new shapes use wedges, corner wedges, cylinders and balls, which are exact. Roblox can also cut at run time with the documented `GeometryService:UnionAsync`. StudioR has not tested that call.

## 9. Monaco

**Proof (official):** Monaco's README says it is not supported in mobile browsers.

**Instead:** CodeMirror 6, which supports touch, with Roblox's own open-source type checker and autocomplete in a worker, StyLua for formatting, and a row of keys the iPad keyboard hides.

## 10. AI models on an iPad

**Proof (arithmetic):** a model needs roughly its file size in memory. A 7-billion-parameter model at 4 bits is about 4 GB, and Safari closes a page long before that on many iPads. The exact point differs by model and has **not been measured**.

**Instead, best first:** (a) Ollama or llama.cpp on a computer on your network, Apple Silicon included, since both projects document Metal support; (b) any OpenAI-style service through your server; (c) a 1 to 2 GB model inside the page with llama.cpp compiled to WebAssembly. The browser test loads a tiny model file and streams from it, which proves the path, not the quality; (d) no AI at all: *Make a game* still builds complete games from tested parts.

## 11. `https` page, `http` model

**Proof (official):** browsers block it as [mixed content](https://www.w3.org/TR/mixed-content/).

**Instead:** run StudioR's server on the same computer as the model with `STUDIOR_LOCAL_AI=1`. Open StudioR from it, or let it pass requests on. It refuses local addresses until you turn that on.

## 12. AI pictures, sounds and meshes

**Proof (reasoning):** open image models are several gigabytes, which meets limit 10, and free hosted ones need accounts StudioR must not require. **Not started:** connecting a picture model as a role. The settings are per role, so it can be added.

**Instead:** materials drawn in code, twenty kinds of ready-made model that vary with every use, and any picture from your device.

## Three kinds of script

Asked for in the project's brief. The script editor shows which kind the open script is.

- **A. Standard Luau** runs anywhere, exactly: maths, tables, strings, modules, coroutines, types. Same VM as Roblox.
- **B. Needs Roblox's API** and runs here on StudioR's emulation. Listed method by method in [preview.md](../compatibility/preview.md).
- **C. Cannot be reproduced here:** other players and real networking, purchases, badges, teleports, text filtering, streaming, avatars, and anything stored on Roblox. These need Roblox itself.
