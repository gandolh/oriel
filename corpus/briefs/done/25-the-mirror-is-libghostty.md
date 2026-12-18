# Task 25: The mirror is libghostty

**Depends on:** [18](../done/18-spike-libghostty-vt-for-the-mirror.md), the spike this builds out, and [19](../done/19-spike-kitty-images-and-what-rex-tells-programs.md), which found what pictures do to it; [13](../done/13-session-reads-try-again-after-a-failure.md), which changes `sessions.ts` and `backoff.ts` first.

**Builder:** Opus: the server's copy of every terminal moves to a new engine, through a hand-written binding to a wasm module.

**Before you start:** run `brief-board guide`.

## Context

For each open terminal, Oriel's server keeps a copy of the screen, the mirror, so a browser can join at any time. Today the copy is a headless xterm.js, started from Rex's `terminal.format` redraw when the stream's snapshot ends and re-synced from that redraw when output goes quiet, because Rex's own snapshot was in Ghostty's format and decoding it needed Zig. Ghostty now ships a prebuilt `ghostty-vt.wasm`. Brief 18's spike bound it by hand and found it exact from the first byte, cheaper than xterm in every case it measured, and safe against damaged snapshots and hostile counts ([spike-libghostty-mirror.md](../../wiki/spike-libghostty-mirror.md)). The owner chose it on 2026-12-17 ([decisions.md](../../wiki/decisions.md)).

This brief replaces the mirror's engine. Viewers keep getting what they get today: a VT stream that xterm.js in the browser draws.

## What is known (2026-12-16, brief 18)

- **The wasm:** `tip` release of ghostty-org/ghostty, commit `5d1dc62`, `ghostty_version` 1.1.1-dev+5d1dc62, 1,275,288 bytes, sha256 `baf1c9f68f103f082979470e5009715e8c0fcf0d798a990bb0aeb70d8eb453bf`, with its `ghostty-vt.wasm.minisig`. GitHub's asset digest recorded that day matches. `tip` is rebuilt in place, so today's download is a different file: the spike's own copy is the one to vendor, and the controller gives you its path.
- **The binding:** `corpus/verify/18-libghostty-mirror/ghostty.ts`, with the other step scripts beside it and how to run them in its README.
- **Decode:** one call for the bytes up to the first nonce-marked `resize`; the decoder ends exactly there, and its parser already holds any unfinished sequence, so nothing is written twice.
- **For a viewer:** the VT formatter with every extra but the palette, soft-wrapped rows joined (`UNWRAP`), gives xterm.js the same screen, history, cursor, modes and styled cells. It draws only the active screen: with the alternate screen up, the primary comes first from a copy (snapshot encoded, decoded, `CSI ? 1049 l`, formatted).
- **Costs, warm, 5,000 lines of history:** written out in 2.8-3.3 ms at 80x24, 5.6-9.1 ms at 250x60 and 29-35 ms at 1000x1000 (89 ms on a busy machine). At 5000x5000, 250 ms and 50 MB, and the instance reached 579 MiB.
- **Memory:** 0.6 MiB an instance; linear memory never shrinks, so a terminal's instance keeps its high-water mark until the instance is dropped. A staged decode to 5,000 lines costs 5.9 MiB and 4-15 ms, Rex's full history 66 MiB and 40-132 ms.
- **Faults:** 1,551 damaged snapshots all failed cleanly, one with `OUT_OF_MEMORY`; a trap left the instance working.

## Decisions

All settled. None is open.

- **One wasm instance per block**, dropped when the block closes, and replaced after a trap. Not a shared instance: it would keep the largest block's high-water mark for good, and a trap in it would cost every block.
- **The wasm is vendored** in `server/vendor/ghostty-vt/` with Ghostty's MIT licence and a `manifest.json` of commit, version, size and sha256. The server checks the file's sha256, `ghostty_version()` and the type JSON's commit against the manifest when it starts, and refuses to start on a mismatch. The minisign signature is checked once, when the file is vendored: minisign isn't installed here, so check it with a short Node script (Ed25519 over the file's BLAKE2b-512, minisign's prehashed form) against the public key Ghostty publishes, and record in the vendor README where the key came from.
- **The binding moves into the server** as `server/src/domain/mirror/ghostty/`: only the calls the mirror uses, typed, each result checked.
- **Staged decode:** the screen first, then the history limit set to 5,000 lines before the history pages decode. The mirror keeps 5,000 lines, as today.
- **`snapshot()` is one synchronous formatter call**, rows joined, palette off, the primary from a copy while the alternate screen is up.
- **What goes:** the `format` redraw as the seed (it stays as the fallback seed below), the quiet re-sync after ordinary output, xterm's write queue and its 50 MB limit, serialising inside a write callback, the server's `bounded-counts.ts` and `@xterm/headless` from the server's dependencies.
- **What stays:** epochs (one per stream start), positions, `since()`, the 4 MiB recent-output buffer and the resize, theme and exit events. The page's `bounded-counts.ts` stays: viewers still get the program's own bytes, and xterm.js needs the bounds. It's now the only copy.
- **Faults:** a snapshot that doesn't decode gets the vt redraw as a fallback seed, written into a fresh libghostty terminal (the snapshot format is outside Ghostty's ABI promise, so a Rex update could change it before the wasm follows). A trap or a refused resize ends the stream and starts over, with a fresh HELLO and a fresh snapshot, within the existing limit of three a minute.
- **Pictures re-seed the copy (from brief 19).** Every prebuilt wasm has Kitty graphics off, so a Kitty graphics command (an APC `G`) in the program's bytes is dropped and the rows after the picture land too high, as they do in xterm today. At the next quiet moment after a program's bytes held an APC `G`, the mirror re-seeds from the vt redraw (the fallback seed path, whose rows are Rex's), and viewers get the fresh snapshot, as brief 07 answers any redraw. That is the only quiet re-sync left. The picture itself stays undrawn: [images-in-the-browser.md](../../todos/images-in-the-browser.md) is that question.
- **Bounds:**
  - Set through the C API: the history (5,000 lines), the APC buffer and its Kitty share, unknown-sequence reports off, Kitty clipboard writes off, and the continuation's size.
  - Oriel's own, before decoding: a snapshot over 32 MiB is refused, and handled like one that doesn't decode.
- **Too large, from brief 14:** a block over 2,000,000 cells isn't kept. The mirror drops its instance and holds no copy. A viewer gets `state: "opening"` with the reason `too_large`, and the page says "This terminal is too large to show (5000 × 5000)." When the block shrinks under the limit, the mirror starts the stream again and the snapshot follows by itself. Nothing disconnects. Why: at 5000x5000 an instance reached 579 MiB, and any Rex client can size a block that large.
- **Tests decode real snapshots.** The fake Rex in `server/src/testing/` sends a `GHOSTSNP` snapshot made with `ghostty_snapshot_encode` from a terminal built in the test. `npm run test:rex` decodes a live snapshot and compares it with `format` text, row by row, so a Rex update that changes the format shows there first.
- **A later wasm update is its own brief**, which runs brief 18's scripts again against the new file.

## Files you OWN

- `server/src/domain/mirror/**` (the binding included), `server/vendor/ghostty-vt/` (new), the server's `package.json` and the lockfile (dropping `@xterm/headless`)
- `server/src/domain/rex/data-stream.ts`, only where the snapshot's bytes are handed to the mirror
- `server/src/features/viewers/viewer.ts` and `hub.ts`, `shared/src/viewer.ts` (the `too_large` reason), `web/src/features/terminal/` (its message only)
- `server/src/testing/` (the fake Rex's snapshot), the `test:rex` checks, the Dockerfile and the service's staging script (so the vendored wasm ships)
- `corpus/verify/25-libghostty-mirror/` (new), `corpus/wiki/streams-and-mirror.md`, `corpus/wiki/viewers.md`, `corpus/todos/mirror-and-session-redesign-notes.md`, `corpus/todos/snapshot-cost-at-large-sizes.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- `corpus/wiki/decisions.md` (the controller wrote the revisit), the access code, the viewer protocol beyond the new reason, the page's look
- Any Rex session that isn't labelled `oriel-test-`

## Steps

1. Vendor the wasm, check its signature and write the manifest and the start-up check. One commit.
2. A failing test first: the fake Rex's `GHOSTSNP` snapshot, decoded by the mirror, gives the same screen as the terminal it was made from.
3. The binding and the mirror on libghostty, with the staged decode, `snapshot()` and the faults; then what goes; then `too_large`. One commit each, with every viewer and mirror test green after each.
4. Measure the costs with brief 18's `cost.ts` against the vendored file and replace the table in `streams-and-mirror.md`.

## Acceptance

- The server starts with the vendored wasm and refuses to start when its hash or version doesn't match the manifest (a test for each).
- `grep -rn "@xterm/headless" server/` finds nothing, and the server's only quiet re-sync is the one after a picture.
- Tests:
  - a decoded snapshot matches its source terminal;
  - a damaged snapshot falls back to the vt redraw;
  - a trap restarts the stream;
  - a block over 2,000,000 cells gives `too_large` and no snapshot, and shrinking it gives the snapshot;
  - with the alternate screen up, a viewer gets the primary and then the alternate screen;
  - after a 4-row Kitty picture (brief 19's probe bytes), the copy's rows match `format` text once quiet, and a second viewer gets the same rows.
- `npm run check` and `npm run test:rex` pass, with no test weakened; `test:rex` compares a live snapshot with `format` text.
- Costs, history full: at most 60 ms at 80x24 and 250x60, and 150 ms at 1000x1000.
- A browser check against the real Rex in an `oriel-test-` session: a shell, `vi`, and a resize while lines flow all draw as before. Screenshots stay in a scratch folder outside the repo and are deleted after.
- The image build is the controller's step (`npm run test:up` builds one): say in the outcome what it should check.

## Owner steps

- `npm run service:update` when convenient.

## Outcome (2026-12-18)

Built as decided, in a Linux cloud container against a Rex 1.0.1 (API revision 31) started there for the purpose, not
the owner's. `brief-board` isn't installed in that container, so `brief-board guide` wasn't run.

- **Commits.** Step 1 is `cec988c`. Steps 2 and 3 landed as one commit, `0947c27`, not one each: the binding, the
  mirror, what goes and `too_large` were built and tested together, and splitting them after the fact would have
  meant commits that were never run green on their own.
- **The mirror** (`server/src/domain/mirror/block-mirror.ts`): one instance per block; staged decode with the bounds
  set between `ready` and the history pages; the snapshot must end at its last byte; the vt redraw seeds a fresh
  terminal when it doesn't decode, ends early or is over 32 MiB (the data stream hands over `null` then). A trap or a
  refused call drops the copy and starts the stream over. `@xterm/headless`, `@xterm/addon-serialize` and the
  server's `bounded-counts.ts` are gone; the binding gained a small `webassembly.d.ts`, since xterm's typings had been
  what brought the WebAssembly types in.
- **One addition the brief didn't name:** a snapshot carries `continuation`, the sequence the program left
  unfinished, and the hub sends it before the bytes that finish it. Encoding a terminal mid-sequence fails with
  `INVALID_VALUE` unless it keeps a continuation, so each terminal keeps up to 64 KiB, and a viewer needs those bytes
  for the program's next ones to make sense.
- **Pictures:** the mirror looks for `ESC _ G` in the program's bytes, also split across chunks, and re-seeds from the
  vt redraw at the next quiet moment; ordinary output is never compared with Rex.
- **`too_large`:** `state: "opening"` with the reason `too_large` and `cols`/`rows` in `shared/src/viewer.ts`; the page
  says "This terminal is too large to show (5000 × 5000)." and opens again when the block shrinks.
- **Tests:** a decoded snapshot matches its source (rows, history, styles, VT); a damaged or missing one falls back;
  a real wasm trap (the binding spied on so the module reads past its memory) and a refused resize restart the
  stream; `too_large` and back; the primary then the alternate screen; brief 19's picture leaves Rex's rows once
  quiet, and a second viewer gets the same. `npm run check`: 58 files, 508 tests, 495 passing; the 13 that fail
  (`listen`, `socket-activation`, `link`) need `::1`, which this container lacks, and failed the same way before the
  brief. `npm run test:rex`: 4 files, 12 tests, including the live snapshot compared row by row with `format` text.
- **Costs** (`corpus/verify/25-libghostty-mirror/cost.ts`, history full): snapshot 2, 8 and 35 ms at 80x24, 250x60
  and 1000x1000; decode on open 9, 22 and 108 ms. With the alternate screen up, 11, 38 and 229 ms: the 1000x1000 case
  is over the 150 ms target, from the copy's encode and decode, and is a
  [todo](../../todos/alternate-screen-snapshot-at-large-sizes.md). Brief 18's `cost.ts` on the vendored file is under
  every target.
- **Browser check** in Chromium against that Rex: a shell with colours, unicode and 2,000 lines of history, `vi` with a
  second viewer joining while it was up, leaving `vi`, and resizes and a viewer joining while lines flowed all drew
  as `rex capture` has them; the server logged no warning. It found the page drawing an emoji one cell wide
  ([todo](../../todos/emoji-width-in-the-page.md)), which predates this brief.
- **For the controller:** build the image with `npm run test:up` and check that it carries `server/vendor/ghostty-vt/`
  (the Dockerfile copies it since `cec988c`), that the server's log says `libghostty-vt 1.1.1-dev+5d1dc62, checked
  against its manifest`, and that a session opens and draws. Brief 07's `parse-cost.ts` measures the xterm mirror and
  now runs only at `cec988c`; brief 18's `viewer.ts` needs `@xterm/headless` added with `--no-save` (both READMEs say so).
