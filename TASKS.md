# Tasks

What works, how it was checked, and what is left. **Checked** means a test in this repository or a look at the running app at iPad and iPhone size. The browser tests run in Chromium and in WebKit, Safari's engine, on every pull request. Nothing here has been run on a real iPad or in Roblox yet: those are in their own list at the end.

`[x]` done and checked · `[~]` works, with the gap named · `[ ]` not started

## 1. Foundation

- [x] Repository, MIT license, strict TypeScript, React, Vite, Tailwind
- [x] Layouts for iPad landscape, iPad portrait, iPhone and desktop, light and dark (`tests/browser`, `@small`)
- [x] Projects saved on the device, automatic save, versions, checkpoints, duplicate, delete (IndexedDB)
- [x] Works with no connection after the first visit; updates wait until you accept them (`tests/browser`: *no connection*)

## 2. 3D editor

- [x] Touch, mouse, trackpad and keyboard camera; perspective and flat views; standard views
- [x] Select, box select, multi-select, group, ungroup, duplicate, copy, paste, align, drop to the ground
- [x] Move, resize and rotate handles with snapping, world or local; dragging over surfaces
- [x] Block, ball, cylinder, wedge, corner wedge, truss, spawn, seat, and all 340 insertable classes
- [x] Explorer with search, reorder and rename. Properties for every class, with attributes, tags, colour and material pickers
- [x] Undo and redo for everything, in one history
- [x] Materials, lights, shadows, sky, time of day, fog, fire, smoke, particles, beams, trails, decals, 3D text and signs
- [~] Apple Pencil works as a precise finger. No pressure or hover yet

## 3. Roblox compatibility

- [x] Read and write `.rbxl`, `.rbxlx`, `.rbxm`, `.rbxmx`; read `.rbx` (`tests/serialization`, 116 files)
- [x] Checked by an independent library, rbx-dom (58 tests)
- [x] Unknown classes and properties kept word for word
- [x] [Registry](docs/compatibility/registry.md) of every class, generated from the code, and a report for each project
- [~] Unions and meshes keep their data and show as boxes ([limits 7 and 8](docs/limits/README.md))

## 4. Luau

- [x] Editor with highlighting, folding, search, formatting, symbol row for the iPad keyboard
- [x] Roblox's own type checker, linter and autocomplete, with the whole Roblox API typed
- [x] API reference with descriptions, offline
- [x] Scripts sorted into plain Luau, emulated here, and needs Roblox
- [x] Play-test with a server and a client, output with line links, a console for both sides
- [~] Emulated API: the common parts. [What is covered](docs/compatibility/preview.md)

## 5. AI

- [x] Works with no AI at all
- [x] Ollama, llama.cpp, any OpenAI-style service, a service behind your server, or a model inside the page
- [x] Seven roles with their own instructions and tools, a different model for each if wanted
- [x] The 22 requested tools and more: checked arguments, structured errors, a log, undo, questions before deleting
- [x] Checkpoint before each run, and roll back
- [x] The fifteen-step workflow, stopping before publishing
- [~] Tested with a scripted stand-in and a tiny random model. Quality with a real model is unknown
- [ ] Picture and vision models as roles

## 6. Roblox integration

- [x] Server for Node and Cloudflare, key kept encrypted, attack tests (`tests/integration`)
- [x] Connect a key, choose or make an experience, save or publish, versions, go back
- [x] Pictures and animations uploaded on the way
- [x] Check in the real engine through Luau execution, compared with what was sent
- [x] Every request matches Roblox's OpenAPI file; [permissions](docs/roblox/permissions.md) listed
- [x] Publish from GitHub with no server (`tools/publish-place.mjs`)
- [~] Sign in with Roblox (OAuth) for uploads; publishing through it is unverified
- [~] Data stores and server messages: the requests exist, there is no screen for them

## 7. Advanced

- [x] Terrain: generate, sculpt, paint, export through a documented call
- [x] Interface editor by touch, device sizes, ready-made pieces, a check for small buttons
- [x] Animation editor: pose by dragging, timeline, easing, seven ready-made movements, R6 and R15
- [x] Characters that talk, wander, patrol and follow, with path-finding
- [x] Whole games from a sentence: survival, obstacle course, collector
- [~] Materials: Roblox's are redrawn. Custom `MaterialVariant` pictures are kept, not shown
- [ ] Curve editor, skinned meshes, facial animation

## 8. Production readiness

- [x] Security: content policy, encrypted vault, request list, lockout, no keys in the page
- [x] Automatic checks on every pull request (`.github/workflows/ci.yml`)
- [x] Self-hosting: [guide](docs/development/deploy.md), Cloudflare configuration, GitHub Pages workflow
- [x] Every dependency and license listed: [LICENSES.md](docs/LICENSES.md)
- [~] Accessibility: labels, keyboard, contrast, reduced motion. No screen-reader pass by a person
- [~] Performance: a generated island is about 100 draw calls, and one simulation step takes about 4 ms on the test machine. Not measured on an iPad

## Only a person can check these

| Check | Result |
|---|---|
| [Ten-minute iPad check](docs/testing/README.md#ten-minute-ipad-check) in Safari | |
| Apple Pencil, Magic Keyboard, trackpad | |
| Connect a real Roblox key and publish a private place | |
| *Check it in the real engine* on that version | |
| Play it in the official Roblox app, and note what differs | |
| A real model through Ollama on a Mac | |
| The Deploy to Cloudflare button | |
