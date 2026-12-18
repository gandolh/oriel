# Brief 18's spike scripts

Whether Ghostty's prebuilt `ghostty-vt.wasm` can be Oriel's mirror: decode Rex's snapshot, follow the stream with
no redraw, give a viewer its screen, and what it costs. Results and the verdict:
[corpus/wiki/spike-libghostty-mirror.md](../../wiki/spike-libghostty-mirror.md).

- `ghostty.ts`: the binding, written by hand. It calls the module's exports (the C API whose headers are in
  ghostty-org/ghostty, in the folder include/ghostty/vt), takes every enum value and struct layout from
  `ghostty_type_json()`, and checks each export's argument count when an instance is made. One `Ghostty` is one
  WebAssembly instance.
- `rex.ts`: throwaway Rex sessions, the control connection, the data stream split at the snapshot's end (the first
  nonce-marked `resize`, then `server/src/lib/rex1.ts` for the rest) and the paged `format` reads.

## Fetching the wasm

Download it into a new, empty folder outside the repo and pass its path to every script. Nothing here downloads it.

```sh
mkdir <folder>
curl -L -o <folder>/ghostty-vt.wasm https://github.com/ghostty-org/ghostty/releases/download/tip/ghostty-vt.wasm
sha256sum <folder>/ghostty-vt.wasm
```

The spike ran `tip` at commit `5d1dc62` (`ghostty_version` 1.1.1-dev+5d1dc62), 1,275,288 bytes, sha256
`baf1c9f68f103f082979470e5009715e8c0fcf0d798a990bb0aeb70d8eb453bf`. That hash holds for that build only: `tip` is
rebuilt and its files replaced on every commit to Ghostty's main branch (the file of 2026-12-12 had the same size and
another hash), and no tagged release ships the wasm (the `vt-1.1.0` download answers 404). Any other hash is another
build: run `load.ts` to see its version and run every step again. The release also has `ghostty-vt.wasm.minisig`, a
minisign signature; the spike didn't check it.

## Running

From the repo root, after `npm install`, with the Node in `.nvmrc`. `viewer.ts` writes into `@xterm/headless`, which the server no
longer depends on since brief 25 (2026-12-18): add it first with `npm install --no-save -w @oriel/server @xterm/headless@6.0.0`. The Rex scripts need Rex running (`rex` on the
`PATH`, its socket at `$XDG_RUNTIME_DIR/rex/server.sock`, or `REX_SOCKET`). Each makes sessions labelled
`oriel-test-18-<case>-<random>` in the system temp folder, kills them at the end, even after a failure, and prints any
`oriel-test-18-` session left. They touch no other session. Captured terminal output stays in memory; `faults.ts`
writes its snapshot to a temporary folder and removes it.

```sh
W=<folder>/ghostty-vt.wasm
npx tsx corpus/verify/18-libghostty-mirror/load.ts $W                       # step 1, and the bounds the C API sets
npx tsx corpus/verify/18-libghostty-mirror/decode.ts $W                     # step 2: shell vi seq300k 250x60 1000x1000
npx tsx corpus/verify/18-libghostty-mirror/follow.ts $W lines 20            # step 3: steady numbered lines
npx tsx corpus/verify/18-libghostty-mirror/follow.ts $W flood 20            # seq 1 3000000 per run
npx tsx corpus/verify/18-libghostty-mirror/follow.ts $W flood 5 5000        # staged decode, history kept to 5,000 lines
npx tsx corpus/verify/18-libghostty-mirror/follow.ts $W vi 5
npx tsx corpus/verify/18-libghostty-mirror/follow.ts $W resize 5            # resizes while output flows
npx tsx corpus/verify/18-libghostty-mirror/follow.ts $W continuation        # no Rex: a snapshot cut inside a sequence
npx tsx corpus/verify/18-libghostty-mirror/viewer.ts $W                     # step 4: synthetic, rex, reflow, wrapped
npx tsx corpus/verify/18-libghostty-mirror/cost.ts $W table 80x24 250x60 1000x1000   # step 5 (table-cold: no warm-up pass)
npx tsx corpus/verify/18-libghostty-mirror/cost.ts $W table 5000x5000       # about 600 MiB
npx tsx corpus/verify/18-libghostty-mirror/cost.ts $W hostile 80x24 1000x1000
npx tsx corpus/verify/18-libghostty-mirror/cost.ts $W memory
npx tsx corpus/verify/18-libghostty-mirror/faults.ts $W                     # step 6
```

The floods, `seq300k`, the 1000x1000 and 5000x5000 cases and the cost table are heavy: run them one at a time on a
shared machine. `cost.ts hostile` and `faults.ts` run each batch in a child process killed after 120 s or 240 s, so a
hang shows as a kill with the last case tried.
