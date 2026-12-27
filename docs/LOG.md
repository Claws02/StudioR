# Work log: StudioR

Newest first.

## 2026-12-27 · The first real Roblox key
- **Cause:** pressing **Find** on a private experience gave "403: Invalid authentication data provided". Reading an experience needs no permission, and the server took that to mean no key. Roblox gives the same words to a caller with no key at all.
- **Did:** the server sends the key wherever Roblox's API file asks for one. The Publish screen lists the experiences a key is limited to, hides **Make a new one** when the key cannot do it, can fill the experience into Roblox's key form, names that form's real buttons, and says what to add when the server lacks its secrets. **Open** and **Connect** no longer start greyed out, which kept password managers from using them.
- **Verified:** the refusal was repeated on Roblox with no key. The stand-in Roblox now refuses the same way, and its test fails without the fix. Roblox's real key form was opened with a filled-in link.
- **Left:** the first save to a real private place.

## 2026-12-27 · The live site opened once, then never again
- **Cause:** the offline worker saved `/index.html`. Cloudflare answers that address with a redirect to `/`, and browsers refuse to open a page from a saved answer that was redirected. The first visit does not use the worker, so it looked fine. Every local server we tested with answers `/index.html` directly.
- **Did:** the worker saves the page from its folder address and strips the redirect mark. On a device holding a broken copy, the new worker takes over at once, because such a device can never show the Update button. Corrected the Cloudflare and Roblox guides from what the first real set-up showed.
- **Verified:** reproduced on the live site and in a test that answers like Cloudflare. The test failed before the change with the same browser error and passes after it, including opening with no connection, and a stuck device recovering with its game still there.
- **Left:** a look on the owner's phone.

## 2026-12-25 · First version
- **Did:** the whole of the first version on branch `build`: scene model and Roblox file formats, 3D editor, Luau tools and play-test, seven AI agents and the fifteen-step workflow, server and publishing, terrain, interface and animation editors, offline use, documents.
- **Verified:** see the evidence column in [TASKS.md](../TASKS.md).
- **Found while filming and fixed:** a tap or mouse press during play stopped input scripts with an unknown key name; the app opened blank where a browser refuses storage.
- **Left:** everything that needs a real iPad, Roblox account or AI model. See "Next up" in [STATUS.md](STATUS.md).
