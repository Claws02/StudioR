#!/usr/bin/env bash
# Builds the two Luau WebAssembly modules from the official Luau source, pinned to one commit.
# Needs: emscripten (tested with 3.1.6 from Ubuntu 24.04), git. Usage: native/luau/build.sh [luau-checkout]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
commit="$(cat "$here/LUAU_COMMIT")"
src="${1:-$root/.cache/luau}"
if [ ! -d "$src/VM" ]; then
  git clone --filter=blob:none https://github.com/luau-lang/luau "$src"
  git -C "$src" checkout -q "$commit"
fi
have="$(git -C "$src" rev-parse HEAD)"
[ "$have" = "$commit" ] || { echo "Luau checkout is at $have, expected $commit" >&2; exit 1; }
obj="$root/.cache/luau-obj"; out="$root/src/luau-wasm"
mkdir -p "$obj" "$out"
flags=(-O2 -DNDEBUG -fwasm-exceptions -std=c++17 -DLUA_API='extern "C"' -DLUACODE_API='extern "C"')
inc=()
for d in Common Ast Bytecode Compiler Config Analysis VM; do inc+=("-I$src/$d/include"); done
inc+=("-I$src/VM/src")
list() { for d in "$@"; do for f in "$src/$d"/src/*.cpp; do echo "$obj/$d-$(basename "$f" .cpp).o"; done; done; }
args="$(printf '%q ' "${flags[@]}" "${inc[@]}")"
for d in Common Ast Bytecode Compiler Config Analysis VM; do
  [ -d "$src/$d/src" ] || continue
  for f in "$src/$d"/src/*.cpp; do
    o="$obj/$d-$(basename "$f" .cpp).o"
    [ -f "$o" ] && [ "$o" -nt "$f" ] || printf '%s\n%s\n' "$f" "$o"
  done
done | xargs -r -n2 -P"$(nproc)" bash -c "em++ $args -c \"\$0\" -o \"\$1\""
link=(-O2 -fwasm-exceptions -sALLOW_MEMORY_GROWTH=1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,worker
  -sFILESYSTEM=0 -sEXPORTED_RUNTIME_METHODS=cwrap,UTF8ToString,stringToUTF8,lengthBytesUTF8 -sEXPORTED_FUNCTIONS=_malloc,_free
  -sTOTAL_STACK=4MB -sUSE_ES6_IMPORT_META=0)
em++ "${flags[@]}" "${inc[@]}" "$here/vm.cpp" $(list VM Compiler Bytecode Ast Common) "${link[@]}" -sEXPORT_NAME=createLuauVm -o "$out/luau-vm.js"
em++ "${flags[@]}" "${inc[@]}" "$here/analysis.cpp" $(list Analysis Config Compiler Bytecode VM Ast Common) "${link[@]}" -sEXPORT_NAME=createLuauAnalysis -o "$out/luau-analysis.js"
ls -la "$out"
