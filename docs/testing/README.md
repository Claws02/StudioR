# Testing

| Suite | What it proves |
|---|---|
| `tests/serialization` | 116 real Roblox files from 58 models and places are read, written and read again with nothing lost, XML and binary agree, and rbx-dom (an independent library) reads what StudioR writes |
| `tests/unit` | Terrain, animation, interface editing, and that every Roblox request matches Roblox's OpenAPI file |
| `tests/preview` | Scripts, physics, characters, remotes, data stores, terrain and animations, running on the real Luau VM |
| `tests/ai` | Tools refuse bad input and undo cleanly, agents recover from errors, generated games type-check and play without errors, many seeds |
| `tests/integration` | The server as an attacker and as a user, publishing against a stand-in Roblox, the command-line publisher |
| `tests/compatibility` | The generated documents match the code |
| `tests/browser` | The built app in a browser at iPad and iPhone size: touch, scripts, making a game, importing, both visual editors, opening again and offline behind a Cloudflare-like host, a model running in the page |

The AI tests use a stand-in model with scripted answers. They prove the plumbing, not how clever a real model is.

## What automatic tests cannot prove

These need a person. Tick them in [TASKS.md](../../TASKS.md) with the date and device.

1. **A real iPad:** Safari itself, frame rate, memory, Pencil, keyboard, trackpad. Playwright's WebKit is Safari's engine on Linux, not Safari on an iPad.
2. **A real Roblox account:** connecting a key, publishing, the engine check, versions.
3. **The official Roblox app:** that a published game looks and plays as expected.
4. **A real AI model:** quality and speed.

### Ten-minute iPad check

1. Open the address in Safari, landscape, then portrait. Add it to the Home Screen and open it from there.
2. Insert > House. Pinch, orbit with one finger, drag the house with the Move handles, undo.
3. Assistant: "A survival game on a tropical island with crafting, hunger, storms and hostile creatures". Press **Play it**. Walk, jump, chop a tree.
4. Interface > Add > Menu. Drag it, resize it. Animate > New > Wave, then drag an arm.
5. Open a script, type `workspace.` and check the suggestions and the keyboard row.
6. Turn on Airplane Mode, close the app, open it again. The project is still there.
