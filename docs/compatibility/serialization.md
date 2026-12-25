# File formats, and how they are tested

| Format | Read | Write |
|---|---|---|
| `.rbxl`, `.rbxm` (binary; LZ4 and Zstandard chunks) | yes | yes |
| `.rbxlx`, `.rbxmx` (XML) | yes | yes |
| `.rbx` (newer archive) | yes, the place inside | no |

`tests/serialization` uses 116 files saved by real Studio versions from 58 models and places, taken from [rbx-test-files](https://github.com/rojo-rbx/rbx-test-files).

1. **Round trip:** read, write and read again. Every instance, property, attribute, tag and reference must be the same.
2. **Two copies agree:** where Studio saved the same thing as XML and binary, both must mean the same to StudioR.
3. **Second opinion:** [rbx-dom](https://github.com/rojo-rbx/rbx-dom), an independent library, reads what StudioR wrote and must see what it sees in Studio's own file.

Known differences: floats in XML from old Studio versions have fewer digits. Properties that Roblox renamed are written under the new name. Terrain made in StudioR is written as a script: [limit 6](../limits/README.md#6-terrain-made-by-studio).

**Not verified:** opening a written file in Roblox Studio itself.
