#!/usr/bin/env bash
# Builds libghostty-vt's wasm with Kitty graphics on, from a Ghostty source tree, with a Zig of the version that
# tree's build.zig.zon asks for. Nothing is downloaded here and nothing is written into this repo: the source, Zig,
# the caches and the output are folders you pass. See README.md beside it.
set -euo pipefail

if [[ $# -ne 4 ]]; then
  echo "usage: build-wasm.sh <ghostty-source> <zig-executable> <cache-folder> <output-folder>" >&2
  exit 2
fi
src="$(cd "$1" && pwd)"
zig="$2"
cache="$3"
out="$4"
mkdir -p "$cache" "$out"
cache="$(cd "$cache" && pwd)"
out="$(cd "$out" && pwd)"

wanted="$(sed -n 's/.*minimum_zig_version = "\(.*\)".*/\1/p' "$src/build.zig.zon")"
have="$("$zig" version)"
if [[ "$have" != "$wanted" ]]; then
  echo "build.zig.zon asks for Zig $wanted; this one is $have" >&2
  exit 1
fi

# Ghostty turns Kitty graphics off for every freestanding target (src/terminal/build_options.zig, kittyGraphics),
# because the feature once needed the OS clock. This is the one line the build changes; it is applied once.
options="$src/src/terminal/build_options.zig"
gate='        if (target.os.tag == .freestanding) return false;'
done='        _ = target; // Kitty graphics allowed on freestanding targets (Oriel spike)'
if grep -qxF "$gate" "$options"; then
  python3 - "$options" "$gate" "$done" <<'PY'
import sys
path, gate, done = sys.argv[1:]
text = open(path).read()
open(path, "w").write(text.replace(gate, done, 1))
PY
  echo "patched: Kitty graphics no longer forced off on freestanding targets"
elif grep -qxF "$done" "$options"; then
  echo "already patched"
else
  echo "the gate in $options changed shape: look at kittyGraphics by hand" >&2
  exit 1
fi

# With the gate open, reading a picture from a path (t=f, t=t) doesn't compile for wasm (std.Io.Dir has no PATH_MAX
# on freestanding). A browser has no files to read anyway, so on freestanding every medium but direct bytes (t=d) is
# refused as unsupported, before a path is looked at.
image="$src/src/terminal/kitty/graphics_image.zig"
anchor='        // Depending on the medium, load the data from the path.'
refuse='        if (comptime builtin.target.os.tag == .freestanding) return error.UnsupportedMedium; // Oriel spike'
if grep -qxF "$refuse" "$image"; then
  echo "already patched: paths refused on freestanding"
elif grep -qxF "$anchor" "$image"; then
  python3 - "$image" "$anchor" "$refuse" <<'PY'
import sys
path, anchor, refuse = sys.argv[1:]
text = open(path).read()
open(path, "w").write(text.replace(anchor, refuse + "\n" + anchor, 1))
PY
  echo "patched: paths refused on freestanding"
else
  echo "the medium switch in $image changed shape: patch it by hand" >&2
  exit 1
fi

# libghostty-vt leaves PNG decoding to the embedder (a callback set with ghostty_sys_set), and a browser has no
# synchronous PNG decoder to give it. Ghostty already links Wuffs when Kitty graphics are on, and the app uses it as
# its decoder; this makes it the library's default decoder too, so PNG pictures (f=100) decode inside the wasm.
sys="$src/src/terminal/sys.zig"
nopng='    if (build_options.artifact == .lib) break :png null;'
wuffs='    if (build_options.artifact == .lib and !build_options.kitty_graphics) break :png null; // Oriel spike'
if grep -qxF "$wuffs" "$sys"; then
  echo "already patched: Wuffs decodes PNG"
elif grep -qxF "$nopng" "$sys"; then
  python3 - "$sys" "$nopng" "$wuffs" <<'PY'
import sys
path, old, new = sys.argv[1:]
text = open(path).read()
open(path, "w").write(text.replace(old, new, 1))
PY
  echo "patched: Wuffs decodes PNG"
else
  echo "decode_png's default in $sys changed shape: patch it by hand" >&2
  exit 1
fi

cd "$src"
ZIG_GLOBAL_CACHE_DIR="$cache/global" ZIG_LOCAL_CACHE_DIR="$cache/local" "$zig" build \
  -Demit-lib-vt \
  -Dtarget=wasm32-freestanding \
  -Doptimize=ReleaseFast \
  -Dstrip=true \
  "-Dlib-version-string=${LIB_VERSION:-1.1.1-dev+kitty}" \
  --prefix "$out"

ls -l "$out/bin/ghostty-vt.wasm"
sha256sum "$out/bin/ghostty-vt.wasm"
