<!-- Written by tools/gen-licenses.mjs. Run it after changing a dependency. -->
# Third-party components

StudioR's own code is [MIT](../LICENSE). Nothing here needs a payment, an account or a subscription.

## Copied into this repository

| Component | Where | License |
|---|---|---|
| [Luau](https://github.com/luau-lang/luau) (VM, compiler, type checker, autocomplete), built to WebAssembly by `native/luau/build.sh` | `src/luau-wasm` | MIT, © 2019-2026 Roblox Corporation, © 1994-2019 Lua.org, PUC-Rio |
| [Roblox creator documentation](https://github.com/Roblox/creator-docs): class, member and enum descriptions, shortened | `public/reference` | CC-BY-4.0, © Roblox Corporation |
| Class and property database, derived from [rbx-dom](https://github.com/rojo-rbx/rbx-dom)'s reflection data | `src/scene/reflection/data.json` | MIT, © Lucien Greathouse and contributors |
| Roblox files used as test fixtures, from [rbx-test-files](https://github.com/rojo-rbx/rbx-test-files) | `tests/fixtures` | MIT, see `tests/fixtures/LICENSE.txt` |

Roblox is a trademark of Roblox Corporation. StudioR draws its own textures, characters and models and ships no Roblox artwork.

## Shipped in the built app

| Package | Version | License |
|---|---|---|
| @codemirror/autocomplete | 6.20.4 | MIT |
| @codemirror/commands | 6.11.2 | MIT |
| @codemirror/language | 6.13.1 | MIT |
| @codemirror/lint | 6.9.8 | MIT |
| @codemirror/search | 6.7.3 | MIT |
| @codemirror/state | 6.7.6 | MIT |
| @codemirror/streamparser | 6.0.0 | MIT |
| @codemirror/view | 6.44.5 | MIT |
| @dimforge/rapier3d-compat | 0.21.0 | Apache-2.0 |
| @fontsource/ibm-plex-mono | 6.0.0 | OFL-1.1 |
| @fontsource/ibm-plex-sans | 6.0.0 | OFL-1.1 |
| @johnnymorganz/stylua | 2.7.0 | MPL-2.0 |
| @lezer/common | 1.5.7 | MIT |
| @lezer/highlight | 1.2.5 | MIT |
| @lezer/lr | 1.4.14 | MIT |
| @marijn/find-cluster-break | 1.0.4 | MIT |
| @wllama/wllama | 4.1.0 | MIT |
| crelt | 1.0.7 | MIT |
| fzstd | 0.1.1 | MIT |
| lucide-react | 1.96.0 | ISC |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| scheduler | 0.28.0 | MIT |
| style-mod | 4.1.5 | MIT |
| three | 0.188.0 | MIT |
| w3c-keyname | 2.2.8 | MIT |

StyLua is MPL-2.0: it is used unmodified, and its source is at [github.com/JohnnyMorganz/StyLua](https://github.com/JohnnyMorganz/StyLua). Rapier is Apache-2.0. IBM Plex is under the SIL Open Font License.

## Used only to build and test

| Package | Version | License |
|---|---|---|
| @tailwindcss/vite | 4.3.5 | MIT |
| @types/node | 26.6.12 | MIT |
| @types/react | 19.3.4 | MIT |
| @types/react-dom | 19.3.0 | MIT |
| @types/three | 0.188.0 | MIT |
| @vitejs/plugin-react | 6.4.0 | MIT |
| playwright | 1.66.1 | Apache-2.0 |
| tailwindcss | 4.3.5 | MIT |
| typescript | 7.1.2 | Apache-2.0 |
| vite | 8.4.6 | MIT |
| vitest | 5.1.2 | MIT |
| yaml | 2.9.1 | ISC |

They bring 61 more packages: 50 MIT, 4 Apache-2.0, 3 MPL-2.0, 1 0BSD, 1 BlueOak-1.0.0, 1 ISC, 1 BSD-3-Clause. The independent file check in `tests/rbx-dom-check` uses rbx-dom's Rust crates (MIT).
