# StudioR

An open-source, iPad-first development environment for Roblox games. It runs in the browser, needs no Roblox Studio and no computer in the room, and writes real Roblox place files.

**Status:** in development. [TASKS.md](TASKS.md) says exactly what works and what has been verified. StudioR is an independent project and is not affiliated with or endorsed by Roblox Corporation.

## What it does

- Builds 3D worlds from real Roblox instances, with touch, Pencil, keyboard and mouse.
- Reads and writes `.rbxl`, `.rbxlx`, `.rbxm` and `.rbxmx`, and reads the newer `.rbx` archive.
- Edits Luau with Roblox's own open-source type checker and autocomplete, compiled to WebAssembly.
- Plays the game in the browser with a server and a client Luau VM. This is an approximation of Roblox, and says so.
- Lets AI agents build and change the project through checked, undoable tools. Any model works; none is required.
- Publishes through Roblox's official Open Cloud APIs from a small server you control.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173, also reachable from an iPad on the same Wi-Fi
npm test           # unit, file-format and preview tests
npm run build      # static site in dist/
```

Node 22 or newer. The built site is plain files and can be hosted anywhere.

## Read next

| Document | For |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the parts fit together and why |
| [ROADMAP.md](ROADMAP.md) | Milestones |
| [TASKS.md](TASKS.md) | The checklist, with how each item was verified |
| [docs/limits](docs/limits/README.md) | Every "impossible", the proof, and the alternative that works |

## License

[MIT](LICENSE). Third-party components and their licenses are in [docs/LICENSES.md](docs/LICENSES.md).
