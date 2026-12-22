# Brief 25's checks

The server's mirror on libghostty-vt: the vendored file's signature, and what the mirror costs. Results:
[corpus/wiki/streams-and-mirror.md](../../wiki/streams-and-mirror.md).

- `minisign.ts`: checks a minisign signature with Node alone (Ed25519 over the file's BLAKE2b-512, then the trusted
  comment's global signature). Run once on 2026-12-17, on the ready-made wasm the server ran until 2026-12-22. The file
  built here since then has no signature, so the first command below no longer runs.
- `cost.ts`: the server's own `BlockMirror` and binding, with no Rex: opening on a snapshot whose 5,000 lines of
  history are full (every cell written, one colour a row), a burst of output, and `snapshot()` with the primary screen
  up and with the alternate screen up (the primary then comes from an encoded and decoded copy). Five runs each; it
  prints the median and the slowest, since the event loop is blocked for all of every call.

Brief 18's `cost.ts` (in `corpus/verify/18-libghostty-mirror/`) measures the engine through the spike's binding; pass it
the vendored file.

## Running

From the repo root, after `npm install`, with the Node in `.nvmrc`. None of these needs Rex.

```sh
npx tsx corpus/verify/25-libghostty-mirror/minisign.ts server/vendor/ghostty-vt/ghostty-vt.wasm server/vendor/ghostty-vt/ghostty-vt.wasm.minisig RWQlAjJC23149WL2sEpT/l0QKy7hMIFhYdQOFy0Z7z7PbneUgvlsnYcV
npx tsx corpus/verify/25-libghostty-mirror/cost.ts 80x24 250x60 1000x1000
npx tsx corpus/verify/18-libghostty-mirror/cost.ts server/vendor/ghostty-vt/ghostty-vt.wasm table 80x24 250x60 1000x1000
```

The 1000x1000 cases are heavy (a 24 MB snapshot, about 90 MiB a wasm instance): run them one at a time on a shared
machine.

## The browser check

Done by hand on 2026-12-18 with Playwright's Chromium against Rex 1.0.1, the built server on a spare port with
`ORIEL_SECRET_FILE` in a scratch folder, and one session made for it, `oriel-test-25-browser` (bash with no startup
files and `PS1=$ `), killed after. Screenshots went to the scratch folder and were deleted.

1. Colours, bold and underline, 24-bit colour, `é ü 漢字 😀` and `seq 1 2000`, then the page opened: the history and
   prompt as Rex has them.
2. `vi` with a line typed; a second viewer joined while it was up: both drew vi. `:q!`: both drew the shell, history
   and the `vi` command line, the primary screen the second viewer got behind vi.
3. 600 lines flowing while the viewport went 1280x800, 900x600, 700x500 and back; then 400 long lines flowing at
   900x700 with a viewer joining mid-flow, and a fourth joining after a styled line: each matched `rex capture` and
   the others. The server logged no warning or error.
