#!/bin/sh
# Builds opus.wasm from the Opus release below. Needs git, clang and
# wasm-ld (on Debian or Ubuntu: apt install clang lld). Run it from anywhere.
set -eu
VERSION=v1.6.1
here=$(cd "$(dirname "$0")" && pwd)
src=${OPUS_SRC:-$(mktemp -d)/opus}
[ -d "$src" ] || git clone -q --depth 1 -b "$VERSION" https://github.com/xiph/opus "$src"
cd "$src"
git diff --quiet || git checkout -q .
git apply "$here/trace.patch"
list() { sed -n "/^$1 *=/,/[^\\\\]\$/p" "$2" | grep -oE '[a-zA-Z0-9_/]+\.c' ; }
clang --target=wasm32 -O3 -flto -std=gnu11 -nostdlib -fno-builtin-pow -fno-builtin-exp -fno-math-errno -mbulk-memory -mnontrapping-fptoint \
  -isystem "$here/shim" -I"$here" -Iinclude -Icelt -Isilk -Isilk/float -Isrc -I. \
  -DOPUS_BUILD -DUSE_ALLOCA -Dalloca=__builtin_alloca -DDISABLE_DEBUG_FLOAT -DOPUS_VERSION="\"$VERSION\"" \
  -DFLOAT_APPROX -Wno-everything \
  -Wl,--no-entry -Wl,-z,stack-size=1048576 -Wl,--allow-undefined-file="$here/imports.txt" -Wl,--strip-all -Wl,--lto-O3 \
  $(list CELT_SOURCES celt_sources.mk) $(list SILK_SOURCES silk_sources.mk) $(list SILK_SOURCES_FLOAT silk_sources.mk) \
  $(list OPUS_SOURCES opus_sources.mk) $(list OPUS_SOURCES_FLOAT opus_sources.mk) \
  "$here/squeeze.c" -o "$here/../../opus.wasm"
git checkout -q .
ls -l "$here/../../opus.wasm"
