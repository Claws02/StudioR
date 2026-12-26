# The AI side

## Without a model

**Make a game** needs no model. A design is worked out from the sentence (theme, kind of game, systems asked for), then built from tested parts in `src/ai/kits`. The scripts, map, interface and characters are ordinary objects you can change afterwards.

## Connecting a model

Assistant > the settings button.

| Choice | Address | Notes |
|---|---|---|
| Ollama | `http://localhost:11434`, or your computer's address | Free |
| llama.cpp server | `http://localhost:8080/v1` | Free. Start it with `--jinja`, so tools work |
| LM Studio, or any service with an OpenAI-style interface and no key | its address | |
| My StudioR server | your server | For services that need a key |
| On this device | a `.gguf` file you pick | Experimental |

The app never keeps an AI key. A key goes straight to your own StudioR server, which stores it encrypted and makes the calls.

A provider is one small object (`src/ai/providers`): it turns messages and tool descriptions into a stream of text and tool calls. Adding one touches nothing else.

An HTTPS page cannot call a plain `http://` address on another computer. Use the StudioR server on that computer, or put it behind HTTPS: [limit and way round](../limits/README.md).

**Not verified:** quality with a real model. The loop, tools and errors are tested with a scripted stand-in, and the in-page engine with a tiny random model that writes nonsense.

## Roles

Each role has its own instructions, temperature and allowed tools, and can use its own model: Game Architect, World Builder, Luau Programmer, UI/UX, Game Systems, QA, Project Manager. They are plain data in `src/ai/roles.ts`.

## Tools

Tools are in `src/ai/tools.ts`. Every tool checks its arguments, answers with `ok` or a named error and a hint, is written to the activity log, and goes through the same undo history as your own edits. Deleting or rewriting something the AI did not make, replacing terrain, and publishing ask you first.

A checkpoint is made before each run. **Undo** takes back the whole run.
