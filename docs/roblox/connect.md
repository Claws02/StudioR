# Connect your Roblox account

StudioR never sees your Roblox password, and no key is ever stored in the browser. A small server that you own holds the key, encrypted, and makes the calls. Put it online for free from an iPad: [deploy.md](../development/deploy.md).

1. In StudioR press **Publish** and type your server's address and passcode.
2. Press **Open Roblox’s key page**. Roblox's own page opens with the permissions already ticked ([what each one is for](permissions.md)). If Roblox made you sign in first, go back and press the button again, or the ticks are missing. The choice of experience shows only once a permission is picked. Choose your experience, set an expiry date, and create it **under your own account**. Roblox says group-owned keys cannot be given the publish permission.
3. Copy the key, go back, paste it. The field empties at once: the key goes to your server, which checks it with Roblox and shows the account, permissions and expiry date. StudioR never shows it again.

To disconnect, press **Disconnect and delete the key from the server**, and delete it on Roblox's [credentials page](https://create.roblox.com/dashboard/credentials).

## Signing in with Roblox instead (OAuth)

Register an app on Roblox's [credentials page](https://create.roblox.com/dashboard/credentials), set its redirect address to `https://YOUR-SERVER/api/roblox/oauth/callback`, and give the server `ROBLOX_CLIENT_ID` and `ROBLOX_CLIENT_SECRET`. Sign-in uses PKCE, and tokens stay on the server.

Roblox's publishing guide describes API keys only, while its API file lists OAuth permissions for the same call. **Not verified:** whether publishing a place works through OAuth. Use a key for publishing.

## About the ready-filled key page

The link format is [documented by Roblox](https://create.roblox.com/docs/cloud/auth/api-keys#build-prefill-links), which also says not to use such links to ask *other people* for their keys. It is fine here because the key goes to a server you own. **If you host StudioR for other people, do not ask them for keys.** Have each person run their own server, or use OAuth.
