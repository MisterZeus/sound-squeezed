#!/bin/sh
# Builds opus.wasm from the Opus release below, and js/opus-plain.js, the same
# thing translated to plain JavaScript for browsers with WebAssembly off. Needs
# git, clang, wasm-ld and Binaryen (on Debian or Ubuntu: apt install clang lld
# binaryen). WASM2JS and WASM_OPT can point to Binaryen's tools. Run it from anywhere.
set -eu
VERSION=v1.6.1
here=$(cd "$(dirname "$0")" && pwd)
src=${OPUS_SRC:-$(mktemp -d)/opus}
[ -d "$src" ] || git clone -q --depth 1 -b "$VERSION" https://github.com/xiph/opus "$src"
cd "$src"
git diff --quiet || git checkout -q .
git apply "$here/trace.patch"
list() { sed -n "/^$1 *=/,/[^\\\\]\$/p" "$2" | grep -oE '[a-zA-Z0-9_/]+\.c' ; }
build() {  # build OUTPUT CLANG-OPTIONS...
  out=$1; shift
  clang --target=wasm32 -flto "$@" -std=gnu11 -nostdlib -fno-builtin-pow -fno-builtin-exp -fno-math-errno \
    -isystem "$here/shim" -I"$here" -Iinclude -Icelt -Isilk -Isilk/float -Isrc -I. \
    -DOPUS_BUILD -DUSE_ALLOCA -Dalloca=__builtin_alloca -DDISABLE_DEBUG_FLOAT -DOPUS_VERSION="\"$VERSION\"" \
    -DFLOAT_APPROX -Wno-everything \
    -Wl,--no-entry -Wl,-z,stack-size=1048576 -Wl,--allow-undefined-file="$here/imports.txt" -Wl,--strip-all -Wl,--lto-O3 \
    $(list CELT_SOURCES celt_sources.mk) $(list SILK_SOURCES silk_sources.mk) $(list SILK_SOURCES_FLOAT silk_sources.mk) \
    $(list OPUS_SOURCES opus_sources.mk) $(list OPUS_SOURCES_FLOAT opus_sources.mk) \
    "$here/squeeze.c" -o "$out"
}
build "$here/../../opus.wasm" -O3 -mbulk-memory -mnontrapping-fptoint

# The translation only knows the oldest instructions. Functions are kept small and
# separate, because browsers hardly speed up giant ones: it's three times faster.
plain="$here/../../js/opus-plain.js"
build "$src/plain.wasm" -O2 -mcpu=mvp -fno-lto -fno-inline-functions -fno-unroll-loops
"${WASM_OPT:-wasm-opt}" -O2 -aimfs 5 -fimfs 0 -ocimfs 0 --mvp-features --enable-sign-ext --signext-lowering "$src/plain.wasm" -o "$src/plain.wasm"
{
  echo "// Made by tools/opus/build.sh from Opus. Don't edit. Licence: tools/opus/COPYING"
  "${WASM2JS:-wasm2js}" -O2 "$src/plain.wasm" | sed "s/^import \* as \([a-zA-Z_]*\) from 'env';/const \1 = Math;/; s/^ *//"
} > "$plain"
rm "$src/plain.wasm"
git checkout -q .
ls -l "$here/../../opus.wasm" "$plain"
