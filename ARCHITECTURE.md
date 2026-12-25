# Architecture

One idea holds StudioR together: **the project is a tree of real Roblox instances, and everything changes it through one door.** Touch, scripts of commands, undo and AI agents all use the same edits, so all of them can be undone, saved, logged and exported.

```mermaid
flowchart TB
  subgraph Browser["The page (works offline)"]
    UI["Editor screens<br>src/app, src/components, src/editor"] --> Doc
    AI["AI agents and tools<br>src/ai"] --> Doc
    Doc["SceneDoc<br>src/scene"] --> View["3D and interface drawing<br>src/scene/render, gui"]
    Doc <--> Files["rbxl, rbxlx, rbxm, rbxmx, rbx<br>src/scene/serialization"]
    Doc <--> DB[("IndexedDB<br>src/storage")]
    Doc --> Play["Play-test: server VM + client VM + Rapier<br>src/preview"]
    Doc --> Check["Type checker and autocomplete<br>src/scripting"]
    Luau["Official Luau as WebAssembly<br>native/luau"] --> Play & Check
  end
  UI --> Server["Your StudioR server (optional)<br>server/"] --> Roblox["Roblox Open Cloud"]
  AI -.-> Local["Ollama, llama.cpp, any OpenAI-style service,<br>or a model in the page"]
  AI -.-> Server
```

## The parts

| Folder | Job | Depends on the page? |
|---|---|---|
| `src/scene` | Instances, properties, values, class database, undo, file formats, terrain, animation clips, interface layout | Only `render` and `gui/dom` |
| `src/scripting` | Luau checking, completion, formatting, script sorting | No |
| `src/preview` | The play-test. `runtime/*.luau` is the emulated Roblox API, written in Luau | Only `player.ts` |
| `src/ai` | Providers, seven roles, their tools, planner, generation steps, game kits | No |
| `src/roblox` | The list of allowed Roblox requests, publishing, engine check | No |
| `src/editor` | Selection, camera, handles, animation stage | Yes |
| `src/app`, `src/components` | React screens | Yes |
| `server` | One `handle(Request, Env)` with a Node and a Cloudflare Worker wrapper | |

Everything marked "No" runs under Node, which is how most tests run.

## Decisions

| Decision | Why | Cost |
|---|---|---|
| Use Roblox's class names, properties and enums as the model, not a format of our own | Nothing is lost or translated on export, and new classes work from the database alone | The class database has to be refreshed |
| Immutable nodes and small operations for undo | Undo of any size is instant, and a drag of 200 steps is one entry | Every edit goes through `transact` |
| Compile the official Luau to WebAssembly instead of using a JavaScript port | Same language behaviour, type errors and completions as Studio | 4 MB, loaded when first needed |
| Two VMs in the play-test | Server and client bugs, such as trusting the client, show up before publishing | More memory |
| Emulated API written in Luau | Runs next to the scripts with no copying, and error text matches Roblox | Coverage grows by hand: [preview.md](docs/compatibility/preview.md) |
| One mesh per shape and material, drawn as instances | About 100 draw calls for a whole island | Individual parts need slot bookkeeping |
| CodeMirror, not Monaco | Monaco does not support mobile browsers | Fewer built-in features |
| Two terrain forms: our voxels, and Studio's untouched bytes | Studio's format is undocumented | Terrain made here travels as a script |
| The server only makes requests on a list | A stolen passcode cannot reach the rest of the account | New features need a list entry |
| Generation works from tested kits, with AI on top | A game is playable with no model, and a weak model cannot break it | Three kinds of game so far: survival, obstacle course, collector |
| Everything from this origin, strict content policy | No tracker, no CDN, works offline | Larger first download |

## Security in short

- The page never holds a Roblox or AI key. [Why](docs/limits/README.md#3-api-keys-in-the-page).
- The server: passcode with a lockout, sessions signed with HMAC, vault encrypted with AES-GCM, same-origin checks plus a required header, an allowed-request list, no secrets in logs, no access to local addresses unless turned on.
- Text from a project, a file or a model is data. Rich text is rebuilt as elements, scripts run only inside the VM, and agents can call only their role's tools with checked arguments.
- Deleting your own work and publishing always ask, unless you turn the first off.

Report a problem through a private [security advisory](https://github.com/Claws02/StudioR/security/advisories/new).
