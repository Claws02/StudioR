# Status: StudioR

**Updated:** 2026-12-26 · **State:** Active
**One line:** the first version is complete enough to make, play and export a game in a browser. It has never touched a real iPad, a real Roblox account or a real AI model.

## In flight
- [Pull request 1](https://github.com/Claws02/StudioR/pull/1), `build` into `main`: everything so far.

## Next up (ranked)
1. Try it on an iPad with the [ten-minute check](testing/README.md#ten-minute-ipad-check), and fix what it finds.
2. Publish one test place with a real key, run the engine check, and open it in the Roblox app. Record what differs.
3. Connect a real model through Ollama and measure how many tool calls succeed.
4. Fill the most-used gaps in [preview.md](compatibility/preview.md): memory stores, more `WorldRoot` and `Humanoid` methods.

## Later / ideas
- A picture model as its own role, mesh import, material pictures on parts, more kinds of generated game, several players in one play-test.

## Waiting on the owner
- Reviewing and merging the pull request, the iPad check, a Roblox key, and choosing where it is hosted.

## Known issues
- Physics is Rapier, not Roblox's solver. Stacks and vehicles behave differently.
- The main script is about 1.5 MB before compression, mostly three.js and the class database.
