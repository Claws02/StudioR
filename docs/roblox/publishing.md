# Publish a game without Roblox Studio

Roblox documents this: [Publish places with API keys](https://create.roblox.com/docs/cloud/guides/usage-place-publishing). StudioR sends a real `.rbxl` to that call.

## From the app

1. [Connect your account](connect.md) once.
2. The experience must exist. **Make a new one** asks Roblox for a private experience (Roblox calls that request experimental). An experience you already have works too, and a private one is the best first test: the [Creator Dashboard](https://create.roblox.com/dashboard/creations) lists them. Seen there on 2026-12-27: no button to make one, and no place to upload a file.
3. Press **Publish**, choose the experience and place, and read the compatibility report. **Save to Roblox, not live** stores a version nobody sees. **Publish now** makes it live, after you confirm.
4. StudioR uploads pictures and animations that Roblox lacks, sends the file, and waits for Roblox to say which version it became.
5. **Check it in the real engine** opens that version inside the real engine, on Roblox's servers, and compares what loaded with what was sent.
6. **Play it in the Roblox app** starts it in the official app.

**Versions** lists earlier ones and can put one back.

## With no server at all

**On the Roblox website or a computer:** save the `.rbxl` with **Just the file** and publish it from Studio on any computer.

**From GitHub, on an iPad:**

1. Make a **private** repository and upload your `.rbxl` and [`tools/publish-place.mjs`](../../tools/publish-place.mjs).
2. In *Settings > Secrets and variables > Actions*, add a secret `ROBLOX_API_KEY`.
3. Add this as `.github/workflows/publish.yml`, with your place id. Press **Run workflow** whenever you want to publish.

```yaml
name: Publish to Roblox
on: workflow_dispatch
permissions: { contents: read }
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: node publish-place.mjs game.rbxl 1234567890
        env: { ROBLOX_API_KEY: "${{ secrets.ROBLOX_API_KEY }}" }
```

## When Roblox says no

| Answer | Usual cause |
|---|---|
| 401 | The key was deleted, expired or copied incompletely |
| 403 | The key lacks `universe-places:write` or `universe:publish` for this experience, or belongs to a group |
| 409 | The place is open in Studio somewhere |
| 429 | Too many requests. Wait a minute |

## Tested, and not

Every step runs in the automatic tests against a stand-in that answers in the shapes of Roblox's documentation. **It has not been run against Roblox itself**, because that needs a real account and key. Only connecting a key has been done for real (2026-12-27).
