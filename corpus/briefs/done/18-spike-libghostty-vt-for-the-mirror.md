# Task 18: Spike: libghostty-vt for the mirror

**Depends on:** nothing. Runs before [13](../done/13-session-reads-try-again-after-a-failure.md) and [14](../superseded/14-a-large-terminal-does-not-stall-the-others.md): its verdict says whether they stand as written.

**Builder:** Opus: a wasm binding written by hand, and a verdict that may reopen a decision.

**Before you start:** run `brief-board guide`.

## Context

For each terminal, Oriel's server keeps a copy of the screen, the mirror, so a browser can join at any time. The copy is `@xterm/headless`, seeded from Rex's `terminal.format` redraw, because the server can't read the Ghostty snapshot Rex sends at the start of every stream. The redraw races the stream: 1-3 ms at ordinary rates, and over 200 ms under a flood, with thousands of lines lost or doubled. So the mirror compares itself with Rex when output goes quiet and redraws again ([streams-and-mirror.md](../../wiki/streams-and-mirror.md)).

On 2026-12-06 [decisions.md](../../wiki/decisions.md) turned down decoding the snapshot with libghostty-vt because it "needs Zig to build and a binding to its C API", and kept wasm as the fallback. The Zig half no longer holds: Ghostty now ships a prebuilt `ghostty-vt.wasm`. If it decodes Rex's snapshot and keeps up with the stream, the mirror is exact from the first byte, and the redraw, its race and the quiet re-sync can go. Briefs 13 and 14 harden the xterm mirror, so this spike decides first whether that mirror stays.

This is a spike: scripts, measurements, a wiki page and a verdict. No product code.

## What is known (checked 2026-12-12)

- The `tip` release of ghostty-org/ghostty on GitHub (a nightly, not a tagged release) has `ghostty-vt.wasm`, the fastest build, and `ghostty-vt-small.wasm`, 10-20% slower. Its notes say every wasm build assumes `simd128`. The file fetched on 2026-12-12 was 1,275,288 bytes, sha256 `7ededd2f1b0ad65f903b94cd6acde819c33f58e1a195d9ae6ab24ef89c05c1a3`.
- It has no imports, and `WebAssembly.compile` accepts it in Node 24.22.1. It was not instantiated. Its 219 exports include `memory`, `ghostty_wasm_alloc` and `ghostty_wasm_free`, `ghostty_terminal_new`, `ghostty_terminal_vt_write`, `ghostty_terminal_resize`, `ghostty_terminal_get`, the snapshot decoder (`ghostty_snapshot_decoder_new_buf`, `_ready`, `_next`, `_decode`, `_free`), the formatter (`ghostty_formatter_terminal_new`, `_set`, `_format_alloc`, `_free`), `ghostty_kitty_graphics_*`, `ghostty_render_state_*`, and `ghostty_version`, `ghostty_build_info` and `ghostty_type_json`.
- The C headers are in ghostty-org/ghostty, in the folder include/ghostty/vt. The libghostty docs describe a "Terminal Snapshot" group with a one-call restore and a staged one that is ready before the history is added. They show the formatter writing plain text by default, with options for styles.
- Rex's snapshot is `GHOSTSNP` version 1 and ends at the first nonce-marked `resize` ([rex-api.md](../../wiki/rex-api.md)). `server/src/domain/rex/data-stream.ts` counts its bytes and never parses them.
- Upstream rweb decoded it in Zig with Ghostty's tag `vt-1.0.1` (`upstream-reference:src/rex/mirror.zig`, `upstream-reference:docs/phase0-result.md`). Its screens matched `rex capture` row for row, vim and 300,000 lines included, with Kitty graphics storage set to 0. Nobody knows which Ghostty Rex 1.0.1 embeds.
- A snapshot can end in the middle of an escape sequence. Upstream found the snapshot's end from its record headers, then wrote the decoder's continuation (the bytes of the unfinished sequence) into the terminal before the bytes that follow (`decoded.continuation` in `upstream-reference:src/rex/mirror.zig`). The wasm exports `ghostty_terminal_continuation_write`, `_buf` and `_alloc`. The same file's header lists the bounds upstream set: scrollback lines and bytes, control strings, and image storage 0.

## Decisions

All settled. None is open.

- **The wasm stays out of the repo.** Download it into a new, empty folder outside the repo, and pass its path to the scripts as an argument. Use a tagged Ghostty release that ships the wasm if one exists when you run this, else `tip`. Record which.
- **A binding written by hand in TypeScript.** No ghostty-web and no `@wterm/ghostty`: both are patched builds. Call the exports directly, and take struct layouts from the headers or `ghostty_type_json`.
- **One wasm instance per block**, so a trap costs one terminal. Measure what an instance costs. If that is too much, measure one instance shared by every block too, and say which you recommend.
- **The real Rex**, in throwaway sessions labelled `oriel-test-`, as brief 01 did, closed at the end.
- **xterm.js stays in the browser.** The spike checks that the formatter's output, written into `@xterm/headless`, gives the same screen. A page on libghostty is a later question.

## Files you OWN

- `corpus/verify/18-libghostty-mirror/`: the scripts and a README saying how to re-run them. No wasm and no captured terminal output.
- `corpus/wiki/spike-libghostty-mirror.md` (new)
- `corpus/wiki/rex-api.md`, `corpus/wiki/streams-and-mirror.md`, `corpus/wiki/open-questions.md` (facts only), `corpus/wiki/status.md`, `corpus/log.md`, `corpus/index.md` (through `bash corpus/lint.sh --index`)

## Files you must NOT touch

- `server/src/`, `web/src/`, `shared/src/`, `package.json` and the lockfile. A spike adds no dependency: `ws`, `tsx` and `@xterm/headless` are already in `node_modules`.
- `corpus/wiki/decisions.md`. The verdict recommends; the controller takes it to the owner.
- Any Rex session not labelled `oriel-test-`. Never restart Rex.

## Steps

1. **Load it.** Instantiate the wasm in the repo's Node (record its version), and print `ghostty_version` and `ghostty_build_info`. Write the smallest binding that makes a terminal, writes bytes, resizes it and reads its screen as plain text through the formatter.
2. **Decode Rex's snapshot.** Open a stream as `corpus/verify/01-rex-from-a-container/stream.mjs` does (attach, `data.connect`, HELLO), keep the bytes before the first nonce-marked `resize`, and decode them. Compare the decoded screen with `terminal.format` in text form, every row, blank ones included, for:
   - a shell after `printf` with SGR colours, wide characters (日本), a combining mark (`e` with U+0301) and an emoji
   - `vi` with its alternate screen up; the main screen behind it must survive
   - 300,000 lines of `seq`, so the history is as long as Rex keeps it
   - a test session resized to 250x60, and one resized to 1000x1000

   Record the snapshot's size and the decode time for each.
3. **Follow the stream.** After the snapshot, write its continuation into the terminal first, if it has one. Then split out the rex1 messages as `server/src/lib/rex1.ts` does, write the program bytes into the terminal and apply each `resize`. Compare with `terminal.format` text once output is quiet, with no redraw at all: 20 runs of steady numbered lines, 20 under a flood (`seq 1 3000000`), and `vi`. The target is zero rows differing.
4. **A screen for a viewer.** Find the formatter options that write VT with colours, modes, the alternate screen, the cursor and the history. Write that output into `@xterm/headless` at the same size and compare the text, the cursor position and the alternate-screen state with the source. List what doesn't carry over: Kitty keyboard flags, images, hyperlinks, anything else. If the formatter can't write styled VT, say so. That alone makes the verdict "no", or "only with a serialiser of our own".
5. **Costs.** Run the cases `corpus/verify/07-viewers/parse-cost.ts` measures through libghostty: a seed, DECALN, the largest repeat, ED and EL, a scroll of the whole screen, a screen of text, and a screen written out with and without 5,000 lines of history. Use 80x24, 250x60 and 1000x1000, and 5000x5000 if memory allows (a wasm32 instance stops at 4 GiB). Add the hostile counts the xterm mirror bounds today: `S`, `T`, `L`, `M`, `I` and `Z` at 2,147,483,647, and a repeat after a cell with a million combining marks. Record the time, the longest event-loop block and whether anything traps. Record memory per instance when idle and with a full history. Put the numbers beside the xterm table.
6. **Faults.** Feed a truncated snapshot, one with a single byte flipped (the format carries CRCs) and random bytes. Record whether each gives a clean error, a trap (`WebAssembly.RuntimeError`) or a hang, and whether the instance still works after a trap.
7. Close every `oriel-test-` session the spike made.

## Acceptance

- `spike-libghostty-mirror.md` records the wasm's release, commit and sha256, Rex's version, each step's commands and numbers, and a verdict: replace the xterm mirror with libghostty, keep xterm, or a stated middle course.
- If the verdict is to replace it, the page outlines the brief that would: what `block-mirror.ts` loses, where the wasm lives and how its version and hash are pinned and checked, what happens to `bounded-counts.ts`, the quiet re-sync and the `terminal.format` reads, and which of upstream's bounds the C API lets it set. It also says whether briefs 13 and 14 stand, need rewriting or are superseded, with the reason for each.
- The README in `corpus/verify/18-libghostty-mirror/` says how to fetch the wasm, check its sha256 and re-run each script.
- `rex-api.md` gains any new fact about the snapshot; `status.md` and `log.md` have the outcome; `bash corpus/lint.sh` passes.
- `rex ls` shows no `oriel-test-` session the spike made.

## Owner steps

None.

## Outcome (2026-12-16)

Verdict: replace the xterm mirror with libghostty, one wasm instance per block, the wasm vendored and pinned by its
sha256, the vt redraw kept only as a fallback seed for a snapshot that doesn't decode. Brief 13 needs rewriting (its
mirror half is superseded, its retries for the session reads stand); brief 14 is superseded (libghostty meets its
targets without the cut by cells; its `too_large` rule moves into the replacement). `decisions.md` is unchanged until
the owner decides. Everything is in [spike-libghostty-mirror.md](../../wiki/spike-libghostty-mirror.md).

- **The wasm:** no tagged release ships it, so `tip`: commit `5d1dc62`, 1.1.1-dev+5d1dc62, sha256 `baf1c9f6…`, built
  ReleaseFast without Kitty graphics. `tip` is replaced in place (the file of 2026-12-12 had another hash).
- **Decode (step 2):** zero rows differing from `format` text in every case, the 96,000-row history of `seq 1 300000`
  (870,885 bytes, 39.5 ms) included. The decoder ends exactly at the nonce-marked `resize`.
- **Follow (step 3):** zero rows differing in 20 steady runs, 20 floods, 5 `vi` runs and 5 live resizes. The decoded
  parser already holds the continuation, so it is not written again (a deviation from the step's wording: writing
  it again would double it); a snapshot cut inside `ESC [ 3` showed that.
- **Viewer (step 4):** the formatter's VT gives xterm the same screen, history, cursor, alternate screen (the
  primary from a decoded copy) and modes, with soft-wrapped rows joined (`UNWRAP`): without it xterm can't reflow
  them on a resize. Not carried: the title, the cursor shape; the palette is left off.
- **Costs (step 5):** no higher than xterm's in any case, both measured warm on the same machine the same day;
  5000x5000 written out in 250 ms and 50 MB (xterm 3.9 s, 1.3 GiB, on 2026-12-09). Ghostty bounds every hostile count itself. 0.6 MiB an instance; Rex's
  full history costs 66 MiB, a staged decode to 5,000 lines 5.9 MiB.
- **Faults (step 6):** 1,551 damaged snapshots, all clean errors (one `OUT_OF_MEMORY`), no trap, no hang; the
  instance kept working, after a trap made on purpose too.
- Scripts and how to re-run them: `corpus/verify/18-libghostty-mirror/`. Every `oriel-test-18-` session was killed;
  `rex ls` showed none afterwards. `npm run check` passed (53 files, 461 tests, as before).
