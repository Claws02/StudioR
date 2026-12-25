# StudioR

An open-source, iPad-first development environment for Roblox games. It runs in the browser, needs no Roblox Studio and no computer in the room, and writes real Roblox place files.

![A game made from one sentence, being played in the browser](docs/images/play.jpg)

**Status:** first version. You can make, script, play and export a game in the browser today. It has not yet been tried on a real iPad or with a real Roblox account: [TASKS.md](TASKS.md) says exactly what was checked and how. StudioR is an independent project and is not affiliated with or endorsed by Roblox Corporation.

## What it does

- Builds 3D worlds from real Roblox instances, with touch, Pencil, keyboard and mouse.
- Reads and writes `.rbxl`, `.rbxlx`, `.rbxm` and `.rbxmx`, and reads the newer `.rbx` archive.
- Edits Luau with Roblox's own open-source type checker and autocomplete, compiled to WebAssembly.
- Plays the game in the browser with a server and a client Luau VM. This is an approximation of Roblox, and says so.
- Makes interfaces and animations by touch, terrain, and characters that walk and talk.
- Turns a sentence into a playable game, with or without an AI model.
- Lets AI agents build and change the project through checked, undoable tools. Any model works; none is required.
- Publishes through Roblox's official Open Cloud APIs from a small server you control.

## Run it

```bash
npm ci
npm start          # builds, then prints an address to open on your iPad (same Wi-Fi)
```

Needs Node 22.18 or newer. No computer? [Put it online for free from an iPad](docs/development/deploy.md). For development use `npm run dev` and `npm test`: [guide](docs/development/README.md).

| Interface editor | Animation editor | Publishing |
|---|---|---|
| ![](docs/images/interface.jpg) | ![](docs/images/animate.jpg) | ![](docs/images/publish.jpg) |

## Read next

| Document | For |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the parts fit together and why |
| [ROADMAP.md](ROADMAP.md) | Milestones |
| [TASKS.md](TASKS.md) | The checklist, with how each item was verified |
| [docs/STATUS.md](docs/STATUS.md) | Where the project stands and what is next |
| [Publish to Roblox](docs/roblox/publishing.md) | Accounts, keys, versions, and publishing without a server |
| [The AI side](docs/ai/README.md) | Models, roles and tools |
| [Compatibility](docs/compatibility/registry.md) | What is shown, simulated or only kept, class by class |
| [docs/limits](docs/limits/README.md) | Every "impossible", the proof, and the alternative that works |

## License

[MIT](LICENSE). Third-party components and their licenses are in [docs/LICENSES.md](docs/LICENSES.md).
