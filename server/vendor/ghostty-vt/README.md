# ghostty-vt.wasm

Ghostty's terminal emulator library, libghostty-vt, built here for WebAssembly from Ghostty's source with Kitty
graphics on. Oriel's server keeps its copy of every open terminal, the mirror, in it (`server/src/domain/mirror/`).
Ghostty is MIT licensed: [LICENSE](LICENSE) is its licence at the commit built. The wasm also holds Wuffs, which
decodes PNG pictures, under the MIT licence in [LICENSE-wuffs](LICENSE-wuffs).

## What is here

| File | What |
| --- | --- |
| `ghostty-vt.wasm` | The build: 1,775,129 bytes, ReleaseFast, stripped, no imports |
| `manifest.json` | The source commit, Zig version, patches, version, size and sha256 |
| `build-wasm.sh` | What built it |
| `LICENSE`, `LICENSE-wuffs` | Ghostty's and Wuffs' licences |

Built on 2026-12-22 from Ghostty commit `5d1dc626f6e6ca98cf6187042837c4c6ca1996f9` with Zig 0.17.0:
`ghostty_version()` 1.1.1-dev+5d1dc62.kitty, sha256
`556ba618c0ea34a95ea892e11dfafc6bc4d302fe24d395ce663e8d1355c7169b`. Two builds that day, each from a freshly unpacked
source with an empty cache of its own, gave this file, and so did the first one, on 2026-12-21.

## Why there is no signature

Until 2026-12-22 this was the ready-made `ghostty-vt.wasm` of Ghostty's `tip` release, with the minisign signature the
Ghostty project gave it. That build has Kitty graphics off, so it lost every picture. Nobody but us can sign a file we
build, and our own signature beside it would prove nothing. What stands in its place is that anyone can build the file
again from the same source and get the same sha256.

## The patches

`build-wasm.sh` changes three lines of the source, and refuses if one it looks for has changed shape:

1. `src/terminal/build_options.zig`: Kitty graphics are no longer turned off for every freestanding target.
2. `src/terminal/kitty/graphics_image.zig`: on a freestanding target a picture sent as anything but direct bytes
   (`t=d`) is refused before a path is read. Reading a file doesn't compile for wasm.
3. `src/terminal/sys.zig`: Wuffs, which Ghostty links when Kitty graphics are on, is the library's PNG decoder. A
   library build has none.

## Building it again

Everything goes in folders outside the repo, each new and empty; the build needs no installed Zig.

```sh
mkdir <zig-folder> && cd <zig-folder>
curl -LO https://ziglang.org/download/0.17.0/zig-x86_64-linux-0.17.0.tar.xz
# as in https://ziglang.org/download/index.json, ["0.17.0"]["x86_64-linux"].shasum:
# 1cbe9df9f27e6b78d14ccbca43b6703a404ef79ef1c463de901d7f088d4e2026
sha256sum zig-x86_64-linux-0.17.0.tar.xz
tar -xf zig-x86_64-linux-0.17.0.tar.xz

mkdir <ghostty-folder> && cd <ghostty-folder>
curl -L -o ghostty.tar.gz https://codeload.github.com/ghostty-org/ghostty/tar.gz/5d1dc626f6e6ca98cf6187042837c4c6ca1996f9
sha256sum ghostty.tar.gz   # 606646677d3e1d649aeb638c2d99b55f2cf78f4dce4b23ffc2759269c4e874ca
mkdir src && tar -xzf ghostty.tar.gz -C src --strip-components=1
```

Then, from the repo root:

```sh
LIB_VERSION=1.1.1-dev+5d1dc62.kitty bash server/vendor/ghostty-vt/build-wasm.sh \
  <ghostty-folder>/src <zig-folder>/zig-x86_64-linux-0.17.0/zig <cache-folder> <output-folder>
```

It takes 5 to 7 minutes and fills the cache folder with about 400 MB: Ghostty's build fetches the packages it names,
each checked against a hash in its source. The last line is the sha256.

## Checks

**When the server starts**, it reads `manifest.json`, compares the file's size and sha256 with it, then compiles the
module and compares `ghostty_version()` and the commit in `ghostty_type_json()`. Any mismatch and it refuses to start.

## Updating

A new wasm is its own brief: build it twice, each time from a clean source and an empty cache, and go on only if both
give the same file. Run `corpus/verify/29-kitty-pictures/decode.ts` and
`corpus/verify/25-libghostty-mirror/cost.ts` against it, then replace the file and the manifest together. Rex's
snapshot format is outside Ghostty's ABI promise, so `npm run test:rex` decodes a live snapshot and compares it with
Rex's own text: run it too.
