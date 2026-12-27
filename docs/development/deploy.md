# Put StudioR online

The app is plain files and works on any https host. The server is optional: it is needed for publishing to Roblox and for AI services that need a key.

## App and server on Cloudflare, from an iPad

Cloudflare's free plan is enough for one person. No card is needed at the time of writing; check their page.

1. Fork this repository. In the [Cloudflare dashboard](https://dash.cloudflare.com) create a Worker by importing that repository, named `studior`.
2. Type the build command `npm run build` and the deploy command `npx wrangler deploy`. Cloudflare's own builds do not run the build command written in [`wrangler.jsonc`](../../wrangler.jsonc). The KV storage is made on the first deploy.
3. In the Worker's *Settings > Variables and secrets*, add two **secrets**: **STUDIOR_PASSCODE** (10 or more characters, you will type it in StudioR) and **STUDIOR_SECRET** (24 or more random characters, never needed again). The list under *Build* is a different one: values there never reach the running server, which then answers "This server is not set up yet".
4. Open the `workers.dev` address in Safari, then *Share > Add to Home Screen*.
5. Press **Publish** in StudioR and type the passcode.

Every merge to `main` then goes live by itself.

## App and server on your own computer

```bash
npm ci
npm start              # builds, then serves the app and server on port 4170
```

It prints the address for your iPad and a passcode. Needs Node 22.18 or newer. The iPad must be on the same Wi-Fi. Data lives in `.studior/`, readable only by you.

Over plain `http://` Safari allows everything except offline use. For https, put it behind a tunnel or proxy and set `STUDIOR_URL`.

| Setting | Meaning |
|---|---|
| `PORT`, `HOST` | Where it listens. Default `4170` on every address |
| `STUDIOR_PASSCODE`, `STUDIOR_SECRET` | Made on the first run when missing |
| `STUDIOR_LOCAL_AI=1` | Lets the app reach Ollama or llama.cpp on this computer through the server |
| `STUDIOR_ORIGINS` | Other sites allowed to use this server, separated by commas |
| `STUDIOR_URL`, `STUDIOR_TRUST_PROXY=1` | Behind a proxy that adds https |
| `ROBLOX_CLIENT_ID`, `ROBLOX_CLIENT_SECRET` | Sign in with Roblox. See [connect.md](../roblox/connect.md) |

## App only

`npm run build` makes `dist/`. `.github/workflows/pages.yml` puts it on GitHub Pages: in *Settings > Pages* choose **GitHub Actions** as the source, then run the workflow. Set `STUDIOR_ORIGINS` on your server to that address if you use both.

## Tested, and not

- The Node server: started as a real process in the tests, restarted, attacked with path tricks.
- The Cloudflare Worker: run in Cloudflare's own local runtime (`wrangler dev`): page, headers, sign-in and storage answered correctly.
- A live `workers.dev` address: opened, and its server reached the passcode step (2026-12-27).
- Cloudflare answers `/index.html` with a redirect to `/`, which `vite preview` and the Node server do not. The first release broke on that at the second visit. `tests/browser/offline.spec.ts` now serves the app the same way.
