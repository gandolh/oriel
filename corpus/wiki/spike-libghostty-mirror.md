---
summary: Brief 18's spike (2026-12-16) - Ghostty's prebuilt ghostty-vt.wasm (tip, commit 5d1dc62) as Oriel's mirror, through a binding written by hand. It decodes Rex 1.0.1's snapshot exactly (shell, vi with the main screen behind it, a 96,000-row history, 250x60, 1000x1000), follows the stream with no redraw (20 steady runs, 20 floods, vi, live resizes; zero rows differing), gives xterm.js the same screen, cursor, modes and history through its VT formatter (soft-wrapped rows joined, so they reflow), costs no more than xterm in any case measured warm on the same machine (far less at large sizes), bounds every hostile count itself, and fails cleanly on damaged snapshots. Verdict - replace the xterm mirror with libghostty, one wasm instance per block, the wasm vendored and pinned by hash, the vt redraw kept only as a fallback seed. Brief 13 needs rewriting (its retries half stands), brief 14 is superseded.
updated: 2026-12-17
---

# Spike: libghostty-vt for the mirror

On 2026-12-06 [decisions.md](decisions.md) kept the mirror on `@xterm/headless`, seeded from `terminal.format`,
because decoding Rex's snapshot "needs Zig to build and a binding to its C API" ([streams-and-mirror.md](streams-and-mirror.md)).
Ghostty now ships a prebuilt `ghostty-vt.wasm`. This spike bound it by hand in TypeScript and ran it against the real
Rex in throwaway `oriel-test-18-` sessions. Scripts and how to re-run them: `corpus/verify/18-libghostty-mirror/`
(its README); each step below names its command, run from the repo root as `npx tsx <script> <wasm> ...`.

**Verdict: replace the xterm mirror with libghostty.** It is exact from the first byte, so the redraw, its race and
the quiet re-sync can go. The outline of that brief, and what happens to briefs 13 and 14, are at the end.

## Versions

| Part | Version |
| --- | --- |
| wasm | `ghostty-vt.wasm` from the `tip` release of ghostty-org/ghostty, commit `5d1dc62`, `ghostty_version` 1.1.1-dev+5d1dc62, 1,275,288 bytes, sha256 `baf1c9f68f103f082979470e5009715e8c0fcf0d798a990bb0aeb70d8eb453bf` |
| Its build (`ghostty_build_info`) | ReleaseFast; SIMD, Kitty graphics and tmux control mode off; snapshot and formatter on |
| Release | No tagged release ships the wasm (the releases list only `tip`; `vt-1.1.0`'s download answers 404). `tip` is rebuilt in place on every commit: the file of 2026-12-12 had the same size and the hash `7ededd2f…` |
| Rex | 1.0.1, commit `fd6318a2`, API revision 31, in WSL |
| Node, xterm | Node 26.15.0, `@xterm/headless` 6.0.0 |

## Step 1: loading it

`load.ts <wasm>`.
The module has 219 exports and no imports; it also exports its function table, so a callback would need a host
function placed in it (the spike used only the `_alloc` and `_buf` calls). Compiling takes about 5 ms once per
process; an instance takes 4-5 ms and 0.6 MiB. A new terminal keeps 10,000 bytes of history (about one 384 KiB page)
until its limits are set. The plain formatter writes the whole terminal, history included.

## Step 2: decoding Rex's snapshot

`decode.ts <wasm>`.
Each case: an `oriel-test-` session, the work, a quiet second, then a stream whose bytes up to the first nonce-marked
`resize` were decoded in one call and compared with `terminal.format` text, every row of history and screen.

| Case | Snapshot | Decode | History rows | Rows compared | Differing |
| --- | --- | --- | --- | --- | --- |
| Shell after `printf` with SGR colours, 日本, `e` + U+0301, an emoji | 1,833 B | 7.5 ms (first call) | 0 | 4 | 0 |
| `vi`, alternate screen up | 8,724 B | 0.7 ms | 0 | 23 | 0; after `:q!` in the stream, 43 rows of the main screen, 0 |
| `seq 1 300000` | 870,885 B | 39.5 ms | 95,990 | 96,014 | 0 |
| Resized to 250x60, `seq 1 3000` | 24,052 B | 4.5 ms | 2,945 | 3,005 | 0 |
| Resized to 1000x1000, `seq 1 3000` | 25,805 B | 20.8 ms | 2,003 | 3,003 | 0 |

In every snapshot the decoder's source offset was exactly the marker's offset, its parser was at ground, and Rex's
own history limit came with it: 64 MiB, no line limit. From WELCOME to the snapshot's end took 1-29 ms.

## Step 3: following the stream

`follow.ts <wasm> lines 20`, `flood 20`, `flood 5 5000`, `vi 5`, `resize 5`, `continuation`.
After the decode, each program byte went into the terminal and each `resize` was applied, with no redraw. Compared
with `format` text once quiet, aligned at the last row: Ghostty drops history a page at a time, so the two sides can
keep different amounts of it, and the rows both hold are compared.

| Case | Runs | Screen rows differing | History rows differing | Notes |
| --- | --- | --- | --- | --- |
| Steady numbered lines, stream opened mid-output | 20 | 0 | 0 (up to 8,021 rows) | longest write 1.1 ms |
| `seq 1 3000000`, stream opened mid-flood | 20 | 0 | 0 (about 96,000 rows) | 20-24 MiB per run at 32-63 MiB/s; longest 64 KiB write 1.6-30 ms, median 5.4; decode 40-132 ms; 66 MiB of wasm; Ghostty kept 1,146 rows more than Rex |
| The same, staged decode, history set to 5,000 lines | 5 | 0 | 0 | decode 4-15 ms, 5.9 MiB of wasm |
| `vi`: open, type, `:r !seq 1 100`, `gg`, `:q!` | 5 | 0 | 0 | |
| Resized to 120x40, then 70-90x20, while lines flow | 5 | 0 | 0 | Rex and libghostty reflow alike |

**The continuation.** No Rex snapshot was cut inside a sequence. A terminal written `plain ESC [ 3`, encoded,
decoded, then written `1mX` shows X in red: the decoded parser already holds the unfinished sequence, so it is not
written again (upstream's Zig, on `vt-1.0.1`, had to). With a maximum continuation of 0 the decoder refuses such a
snapshot with `LIMIT_EXCEEDED`.

## Step 4: a screen for a viewer

`viewer.ts <wasm>` (cases `synthetic`, `rex`, `reflow`, `wrapped`).
The VT formatter (all extras but the palette, trim off, soft-wrapped rows joined), written into `@xterm/headless` at
the same size, gave the same screen rows, history (272 rows), cursor, cursor visibility, alternate-screen state, modes
(2004, 1002 mouse tracking, 1004, cursor and keypad application modes, origin, wraparound, insert) and styled cells
(bold, 256-colour and true-colour foreground and background, italic, underline, strikethrough, inverse, a wide and a
combining character), for a terminal built in the spike and for Rex's `vi` snapshot, whose xterm screen also equals
Rex's own text. Lines written raw into both and resized to 25x10, 60x12 and 33x8 gave the same rows, history and cursor.

**Wrapped rows must go out joined** (the formatter's `UNWRAP`). Without it each soft-wrapped row is written as its
own line: the screen matches at first, but xterm doesn't mark the rows wrapped, and after a resize to 25x10, 7 screen
rows and 138 of 155 history rows differed from libghostty. With it, xterm's wrap marks equal those of an xterm fed the
raw bytes, and after both resizes every row and the cursor matched.

The formatter draws only the active screen. With the alternate screen up, the viewer gets the primary first, from a
copy (snapshot encoded, decoded, `CSI ? 1049 l`, formatted), then the alternate screen, whose output carries
`CSI ? 1049 h`; xterm then held the main screen and its history behind it, row for row.

What doesn't carry over:

- Not written: the window title, the cursor shape (DECSCUSR), the default colours (OSC 10, 11, 12; Rex's `theme`
  message has them).
- Written, but xterm.js 6 has no handler for them (read from its bundle): Kitty keyboard flags, modifyOtherKeys,
  the working directory (OSC 7) and grapheme clustering (2027). Rex encodes the keys.
- The palette extra writes Ghostty's own 256 entries (5,522 bytes), which would replace the page's theme: leave it off.
- Written and kept, read back from xterm's internals: the scrolling region, tab stops, SGR mouse (1006), the G1
  line-drawing set, the hyperlink on its cells (OSC 8) and protection (DECSCA).
- Not checked here: a Rex snapshot holding Kitty images. Brief 19 checked it on 2026-12-17: this build decodes such
  a snapshot cleanly with Rex's rows, but following the stream it drops the picture and puts the rows after it too
  high, as xterm does ([terminal-features.md](terminal-features.md)). Pictures are the exception to "exact from the
  first byte", and brief 25 re-seeds the copy after one.

## Step 5: costs

`cost.ts <wasm> table 80x24 250x60 1000x1000` (then `5000x5000`, `table-cold`, `hostile`, `memory`); xterm's figures
from `corpus/verify/07-viewers/parse-cost.ts 80x24 250x60 1000x1000`, run on the same machine the same day (Node
26.15.0, `@xterm/headless` 6.0.0). Each cell: xterm, then libghostty's range over three runs after a warm-up pass,
5,000 lines of history allowed, the VT written out with rows joined (no row here is soft-wrapped, so the join's cost
is unmeasured). Every call is synchronous, so the event loop is blocked for all of it. The 5000x5000 column's xterm
figures are brief 07's (2026-12-09, Node 24, in a container, [streams-and-mirror.md](streams-and-mirror.md));
libghostty's are one run today.

| Work | 80x24 | 250x60 | 1000x1000 | 5000x5000 |
| --- | --- | --- | --- | --- |
| Seed: a fresh terminal and a full-screen redraw | 9 → 0.3 ms | 2 → 0.3-0.4 ms | 20 → 6.1-6.2 ms | 441 → 167 ms |
| DECALN | 2 → 0.0 ms | 1 → 0.0 ms | 4 → 1.3-1.5 ms | 74 → 39 ms |
| `REP` 65,535 | 1 → 0.3 ms | 1 → 0.2-0.3 ms | 3 → 0.1 ms | 5 → 0.1 ms |
| ED 2 | 1 → 0.0 ms | 0 → 0.0 ms | 12 → 1.2-1.4 ms | 156 → 57 ms |
| EL 2 on every row | 1 → 0.0 ms | 1 → 0.0 ms | 5 → 0.1-0.2 ms | 86 → 1.1 ms |
| SU by the row count | 1 → 0.0 ms | 1 → 0.0 ms | 20 → 4.1-4.4 ms | 385 → 154 ms |
| A full screen of text | 1 → 0.0 ms | 1 → 0.0 ms | 10 → 2.6-4.3 ms | 237 → 67 ms |
| The screen written out | 3 → 0.2 ms | 2 → 0.4-0.5 ms | 75 → 9.7-10.8 ms | 3,880 ms, 1.3 GiB → 250 ms, 50 MB |
| 5,000 lines into the history | 21 → 2.8-3.5 ms | 33 → 8.6-9.4 ms | 98 → 37.5-38.8 ms | not run |
| With the history full | 47 → 2.8-3.3 ms | 97 → 5.6-9.1 ms | 661 → 29.4-35.2 ms | not run |

Warm, libghostty is higher in no cell (xterm's script rounds to whole milliseconds). `parse-cost.ts` has no warm-up,
so xterm's 80x24 seed includes V8's first compile. Ghostty drops history a page at a time, so it held 4,475, 4,935 and
4,976 history rows to xterm's 5,000. libghostty cold (`table-cold`, 80x24): seed 2.1 ms, `REP` 1.1 ms and a first VT
write-out of 13 ms, once per process. On a busy machine earlier the same day the 1000x1000 write-out with history took
89 ms (163 ms in a run with no warm-up). A snapshot encode takes 1.1-1.3, 2.1-2.4 and 12.1-12.7 ms at the three sizes;
at 5000x5000 the wasm reached 579 MiB.

**Hostile counts**, each in a fresh child process at 80x24 and 1000x1000: `S`, `T`, `L` and `M` at 2,147,483,647
took 2.5-31 ms, `I` and `Z` at most 1.1 ms, `REP` at that count at most 3.7 ms, a million combining marks on one
cell 87-98 ms and a `REP` 2,147,483,647 after them 80-92 ms. No trap, no processing error, and each terminal wrote
and formatted afterwards. Ghostty bounds these counts itself.

**Memory.** An instance is 0.6 MiB. A terminal idle and then with 5,000 lines of history: 1.3 and 4.8 MiB at 80x24,
1.3 and 13.5 MiB at 250x60, 9.3 and 58.2 MiB at 1000x1000. With Rex's own limit (64 MiB, no line limit) an 80-column
terminal reaches about 97,000 rows and 66 MiB. Linear memory never shrinks: freeing a terminal leaves its instance at
its high-water mark until the instance itself is dropped. At these sizes one instance per block is affordable, so a
shared instance wasn't measured: it would keep the largest block's high-water mark for good, and a trap in it would
cost every block.

## Step 6: faults

On a 21,773-byte snapshot from Rex, decoded by one instance per batch, each batch in a child process with a time limit:

| Input | Tries | Result |
| --- | --- | --- |
| Truncated at 75 lengths, 0 to one byte short | 75 | all `INVALID_VALUE` |
| One bit flipped (0x01 and 0x80) at every one of the first 128 and last 64 bytes and 400 spread | 1,176 | 1,175 `INVALID_VALUE`, 1 `OUT_OF_MEMORY` (byte 1,034; the instance grew to 34 MiB and kept it) |
| Random bytes, 16 B to 100 KB, half behind the real 16-byte header | 300 | all `INVALID_VALUE` |

No damaged snapshot decoded, none trapped or hung, and the instance worked after each. A trap made on purpose (a
write from an address past the memory) raised `WebAssembly.RuntimeError: memory access out of bounds`, and the same
terminal and instance went on working. The build is ReleaseFast: a bug inside libghostty would more likely corrupt
memory quietly than trap.

## The brief that would replace the mirror

- **`block-mirror.ts` loses** the `format` redraw (its paging, `blob_read`, the bytes held during the call), the
  quiet re-sync and its timer, xterm's write queue and its 50 MB limit, and serialising inside a write callback. It
  keeps epochs (one per stream start), positions, `since()`, the 4 MiB recent-output buffer and the resize, theme and
  exit events. `snapshot()` becomes a synchronous formatter call with rows joined (`UNWRAP`), the primary from a copy
  while the alternate screen is up, without the palette.
- **One instance per block**, decoded in stages: the screen first, then 5,000 lines of history set before the history
  pages (5.9 MiB and 4-15 ms instead of 66 MiB and 40-132 ms for Rex's full history).
- **The wasm** can't be fetched by a pinned URL (`tip` is overwritten in place). Vendor it with Ghostty's MIT licence
  and a manifest of commit, version, size and sha256, checked when the server starts, with `ghostty_version()` and
  the type JSON's commit compared too. Checking the minisign signature is a vendoring step. Updating the wasm is a
  brief that runs this spike's scripts again.
- **`bounded-counts.ts`**: the server's copy goes. The page's copy stays: viewers still get the program's own bytes,
  and xterm.js in the browser needs the bounds.
- **The quiet re-sync and the `format` reads go.** A snapshot that doesn't decode, a trap or a refused resize ends the
  stream and starts over (a fresh HELLO, a fresh snapshot) within the existing 3-a-minute limit. Keep the vt redraw
  only as a fallback seed, written into a libghostty terminal, when a snapshot doesn't decode: the snapshot format is
  outside Ghostty's ABI promise, and a Rex update could change it before the wasm follows. `test:rex` decodes a live
  snapshot and compares it with `format` text, so such a change shows there first.
- **Upstream's bounds through the C API:** settable are history lines and bytes, the APC buffer and its Kitty share,
  unknown-sequence reports (0, off, by default), Kitty clipboard writes and the continuation's size. Not settable:
  the OSC and DCS string buffers (upstream's 64 KiB `max_control_string`; Ghostty's defaults apply). The Kitty image
  limit answers `UNSUPPORTED`, as this build has no Kitty graphics. Oriel's own, before decoding: the snapshot's size
  and a resize's size.
- **Tests** need a `GHOSTSNP` snapshot from the fake Rex: `ghostty_snapshot_encode` of a terminal made in the test.

## Briefs 13 and 14

- **13 needs rewriting.** Its mirror half (an `Emulator` around xterm, the overflow rule for xterm's write queue, a
  redraw for every fault, the server's `boundCounts` moved to `shared/`) is superseded by the replacement. Its other
  half stands: one `retryWithBackoff` for the reset read, the view refresh and the list read in `sessions.ts`, which
  doesn't touch the mirror. The page's `bounded-counts.ts` becomes the only copy.
- **14 is superseded.** libghostty meets its targets without cutting the history by cells: with 5,000 lines,
  2.8-3.3 ms at 80x24, 5.6-9.1 ms at 250x60 and 29-35 ms at 1000x1000 (89 ms on a busy machine; its targets: 60, 60
  and 150 ms). Its `too_large` rule for a block over 2,000,000 cells keeps its reason (250 ms and 50 MB a join at
  5000x5000, and a browser at that size) and belongs in the replacement brief.
