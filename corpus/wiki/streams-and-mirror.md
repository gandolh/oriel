---
summary: How Oriel's server reads a block's terminal stream and keeps its screen, as built by brief 04 on 2026-12-06 and moved to libghostty by brief 25 on 2026-12-18, with pictures since brief 30. A DataStream per block opens a data connection (ticket, HELLO or RESUME), counts every raw byte for resumes, and starts over with a new ticket when Rex asks (at most one fresh HELLO per trigger, 3 a minute). It hands Rex's Ghostty snapshot to the mirror, then splits the stream into program bytes and rex1 messages. A BlockMirror is one libghostty-vt wasm instance per block, decoded from that snapshot (the vt redraw only when it doesn't decode), with epochs and positions so a joining viewer gets a synchronous snapshot() then since() with no gap. Since brief 30 (2026-12-22) the copy keeps the Kitty pictures programs show, 16 MiB a screen, and a snapshot carries them; a picture it refuses starts the stream over, at most twice a minute. A trap or a refused call starts the stream over too; a block over 2,000,000 cells keeps no copy (too_large). The limits are 5,000 lines of history, 4 MiB of recent output, 4 MiB held while opening, 32 MiB of snapshot and 64 KiB for a rex1 message's body. Costs measured on 2026-12-18.
updated: 2026-12-22
---

# Streams and the mirror

Code: `server/src/domain/rex/data-stream.ts` (the data connection), `server/src/domain/mirror/` (`block-mirror.ts`,
`pictures.ts`, `streams.ts`, and `ghostty/`: `binding.ts` and `picture-store.ts`, the hand-written binding, and
`vendored.ts`, the start-up check), the wasm itself in `server/vendor/ghostty-vt/` (its README says how it is built), pure helpers in `server/src/lib/`
(`handshake.ts`, `rex1.ts`), and the fake Rex's data side in `server/src/testing/fake-rex-data.ts`, which sends a
real snapshot (`server/src/testing/ghostty.ts`) and encodes Rex's side of the handshake and the rex1 messages with
`server/src/testing/rex-wire.ts`. Rex's side of each detail is in
[rex-api.md](rex-api.md); the control client they build on is in [rex-client.md](rex-client.md). The browser
reaches a block through the viewers feature ([viewers.md](viewers.md)).

## The stream's life

1. `StreamsManager.acquire(sessionId, blockId)` opens one stream per block, whatever the number of holders. It
   attaches the session through the `SessionModel` (safe to repeat), calls `data.connect` for a ticket, opens
   `/api/data` and sends HELLO within 5 s.
2. After WELCOME every binary message is stream bytes. The **snapshot** (Ghostty's `GHOSTSNP` format) is collected,
   up to 32 MiB, and handed to the mirror with the first nonce-marked `resize`, where it ends; past 32 MiB the
   mirror gets none and treats it as one that didn't decode. A handler that starts the stream over stops the rest
   of the chunk. From then on the `Rex1Splitter` splits the rest into program bytes and `resize`, `theme` and `child_exited` messages. Only `ESC _ rex1;<nonce>;` opens a message, and any other
   ESC in its body ends it as program bytes, as a terminal's parser would; so a look-alike a program prints holds
   nothing back and can't swallow Rex's next message.
3. **Two counters, never merged.** The stream's `resumeOffset()` is every byte received after a WELCOME on every
   connection of the stream (snapshot, rex1 messages, bytes the splitter still holds); a RESUME carries it. The
   mirror's `position` counts program bytes only.
4. **A drop** (no close frame, or 1001 `keepalive timeout`, or any close not listed below) resumes with the
   latest token and the exact resume offset, retrying with a backoff until the resume window the WELCOME gave has
   passed. The window is measured on the monotonic clock (`performance.now()`), since WSL's wall clock jumps
   seconds at a time.
5. **Start over** with a new ticket and a HELLO (a fresh snapshot follows, so the mirror is seeded again) on 1013,
   on 1001 `data provider canceled` (without a resume, once the control client is ready), after a refused RESUME,
   and after a control `reset` with `resumed: false` (which supersedes whatever was in flight, so a cancel and a
   reset together cost one ticket). A block whose stream started over 3 times in the last 60 s (on the monotonic
   clock) waits until the oldest of those is 60 s old before the next fresh HELLO, and logs the wait once: Rex
   welcoming a stream and closing it with 1013 straight away would otherwise set the pace.
6. **At most one fresh HELLO per trigger.** If it is refused, or its connection closes before the reply, the stream
   ends with an error and stays ended until something new happens: a control `reset` or a new `acquire`. A fresh
   HELLO refused with `0x02` resumes if a token is held; any other refusal of a HELLO ends the stream.
7. **Ends:** 1000 (the stream ended), 4000 `block closed` (for good; `session.destroy` produces it, checked live),
   1008 `data provider unavailable` and 1011 `data provider failed` (an error). A REJECT is handled when it
   arrives and the close after it is not listened to; a close with the reason `data handshake rejected` on a
   stream that had a WELCOME ends it with an error, whatever its code. `release()` on the last holder
   closes with 1000, which ends the stream on Rex's side.

A handle's state is `opening`, `live` or `closed` with a reason; a stream that ended with an error is started
again by the next `acquire`.

Errors are caught where they start, since one that reaches the process stops the server. A stream or status
handler that throws is logged and the stream goes on; a data socket that can't be opened ends the stream with an
error. Every libghostty call is synchronous and checked: a trap or a result other than success is a fault of the
mirror (below), never a throw out of it.

## The mirror's guarantees

- **One wasm instance per block**, holding one libghostty terminal at the size of the latest `resize`, dropped when
  the block closes or its stream starts over (linear memory never shrinks, so a fresh instance is how a copy gives
  its high-water mark back). The module is compiled once, when the server starts, after `vendored.ts` checked the
  file's size and sha256, `ghostty_version()` and the type JSON's commit against `manifest.json`; any mismatch and
  the server refuses to start. Enum values and struct layouts come from `ghostty_type_json()`, and each export's
  argument count is checked when an instance is made.
- **Decoded from Rex's snapshot.** `open()` decodes it in stages: the decoder is made ready, the history limit and
  the other bounds are set, then the pages decode to the end. It must end exactly at the snapshot's last byte; the
  terminal is then resized to Rex's `resize` if they differ. The decoder keeps any sequence the snapshot cut, so the
  program bytes after it finish it and nothing is written twice.
- **The vt redraw is the fallback seed**, for a snapshot that doesn't decode, ends early or is over 32 MiB (Rex's
  format is outside Ghostty's ABI promise). The mirror reads `format` in vt form (paged with `max_bytes` 983,040),
  writes it into a fresh terminal, then the program bytes and resizes that came during the read, and goes live at
  once. If the read fails it stays `opening`, holds at most 4 MiB of program bytes (past that it drops them, and
  redraws again when quiet once live), and tries again on the next control `reset` that resumed or at the next quiet
  moment after output.
- **Bounds set through the C API** on every terminal: 5,000 lines of history (no byte limit), 64 KiB of APC string
  (so of one piece of a picture), 16 MiB of decoded pictures a screen, no unknown-sequence reports, no clipboard writes, and 64 KiB of continuation (an
  unfinished sequence or character it keeps). Ghostty bounds the hostile counts itself (brief 18 measured each).
- **Epochs and positions.** Each seed and each `startOver()` (a new stream) moves the epoch. A position is the number
  of program bytes since the seed. `onOutput` delivers `{ epoch, position (where the data starts), data }`.
- **`snapshot()` is synchronous**: one formatter call on the active screen, VT with every extra but the palette,
  soft-wrapped rows joined (`UNWRAP`) so xterm.js reflows them. With the alternate screen up the primary comes
  first: the terminal is encoded, decoded into a second terminal (of the same instance, or of a throwaway one if it
  ever held a picture), `CSI ? 1049 l` written to it, and that formatted. The result is `{ cols, rows, data, continuation, epoch, position }`; `continuation` is the
  unfinished sequence the program's next bytes complete, sent to a viewer before them. Null unless live.
- `since(epoch, position)` returns the bytes after it, or null for another epoch, a position ahead of the output, or
  one older than the 4 MiB recent-output buffer. A viewer restores `data` and `continuation`, then applies `since`.
- A re-seed emits `onRedraw(epoch)` before the state turns `live`, so a viewer waiting to join gets one snapshot.
- **Faults.** A trap, or a call libghostty refuses (a write, a resize, a snapshot), drops the copy, logs `the
  mirror's terminal ... its stream starts over`, and starts the stream over: a fresh HELLO and a fresh snapshot,
  within the limit of 3 a minute.
- **Too large.** A block over 2,000,000 cells keeps no copy: the instance is dropped, output is ignored, and the
  state is `too_large` with the size (each later size is announced). When it shrinks under the limit the stream
  starts over and the snapshot follows. At 5000x5000 an instance reached 579 MiB in brief 18.
- The terminal's answers to queries go nowhere: no `WRITE_PTY` callback is set.
- Theme and `child_exited` are kept (`theme()`, `exitCode()`) and announced (`onTheme`, `onExit`) when they
  arrive, in order with the output. A `resize` while live is announced (`onResize`) when the mirror takes it,
  between the output before and after it; one that arrives during a seed is applied after the redraw.

## Pictures

The copy keeps the pictures a program shows (Kitty's APC `G`) and follows the stream with Rex's rows after them. The
page draws none yet ([task 31](../briefs/todo/31-the-page-draws-pictures.md)). `pictures.ts` writes every program byte,
stopping where an APC string starts and ends, and compares the store's generation around each command.

- **In a snapshot.** After the modes and before the text: each stored picture as `a=t,q=2`, its decoded pixels
  (`f=24` or `f=32`) as base64 in 4,096-character pieces. Then the text, and each place right after the line it is on:
  the cursor up to its row, `a=p,q=2,C=1` with the program's own numbers, and back down. A place is written with its
  line because one in the history can't be reached afterwards: no cursor goes there. A terminal that never held a
  picture is written as before, in one call.
- **Refused pictures.** The wasm takes no path, no piece over 64 KiB and no picture over 16 MiB, and doesn't move the
  cursor for them. The stream then starts over at the next quiet moment (300 ms), since Rex's snapshot has the pixels.
  At most twice in 60 s and 5 s apart, so a program that keeps sending them can't use up the stream's 3 fresh HELLOs
  and close the terminal: between restarts it stays live, with rows that may be off.
- **Viewers that followed the stream** get one snapshot at the next quiet moment after a picture that moved the
  cursor, because today's page doesn't move its own. So does one that joined between two pieces of a picture: that one
  must stay once the page draws pictures.
- **Paths never arrive.** Rex 1.0.1 reads a PNG named by `t=f`, `t=t` or `t=s` itself and streams it on as `t=d`
  pieces (checked live on 2026-12-22). Only one Rex can't show (a missing file, raw pixels in a file) stays a path; Rex
  draws nothing for it either.
- **Cell size.** A picture sent without a size in cells covers as many as its pixels fill. A cell is what
  Rex's `resize` says: 8x16 pixels in a session no client has sized (checked live), and 8x16 when it gives none.
- **Not carried:** a picture's number (`I=`), an animation's other frames, the link between places set relative to one
  another (each is written where it is), and a place on a line longer than the whole screen.
- **A snapshot of Rex's over 32 MiB** seeds from the vt redraw, so its pictures are lost: pixels are raw in it, so two
  or three full-size ones are enough. The rows are right.
- **Memory.** 1.8 MiB for an empty terminal's instance; 34 with one 2560x1440 picture, 50 once a second one pushed
  it out, 114 after a snapshot under a full-screen program, 178 with one on both screens. It is given back when the stream
  starts over or the block closes. That picture's snapshot is 19.7 MB and takes about 75 ms, and xterm.js skips it in
  0.4 s. Ten terminals with no pictures: 156 MB for the server, 151 MB before brief 30 (medians of three runs).

## Limits

| Limit | Value |
| --- | --- |
| History in the mirror | 5,000 lines |
| Recent-output buffer for `since` | 4 MiB |
| Program bytes held while opening or seeding | 4 MiB |
| Rex's snapshot | 32 MiB; past it, the vt redraw seeds |
| A block the mirror keeps | 2,000,000 cells; past it, `too_large` |
| A program's APC string, one piece of a picture included | 64 KiB |
| Decoded pictures | 16 MiB a screen (primary and alternate each); the oldest go first |
| Restarts for a refused picture | 2 in 60 s, 5 s apart |
| An unfinished sequence kept (continuation) | 64 KiB |
| A `rex1` message's body, after `ESC _ rex1;<nonce>;` | program bytes past 64 KiB, or at any ESC but `ESC \` |
| Quiet period | 300 ms |
| HELLO and its reply | 5 s |
| Fresh HELLOs per block | 3 in 60 s; the next waits |

## Tests

`npm run check` runs the fake-Rex tests: every handshake message, the splitter at every chunk boundary, every
close in the table, the exact resume count (the fake refuses a wrong one with 0x03 or 0x05), one stream for two
holders, restarts after a reset. The fake sends a real `GHOSTSNP` snapshot of a terminal built in the test, and the
mirror's tests check that it decodes to the same rows, history, styles and VT as its source (5,000 lines of history,
a character split at its end, a size that differs), that a damaged or missing snapshot falls back to the
redraw, a real wasm trap and a refused resize starting the stream over, `too_large` and back, and the alternate screen
with the primary behind it. `pictures.test.ts` draws a snapshot in a fresh terminal of the same wasm and finds the
picture's pixels, place, cursor and rows: on screen, behind a full-screen program, scrolled into the history and
deleted; then each refused kind, and the limit on restarts. `npm run test:rex` decodes a live snapshot (colours, unicode, `seq 1 3000`) and compares it with
`format` text row by row, so a Rex update that changes the format shows there first; `live.rex.test.ts` also checks
a mirror equal to Rex's text, a resumed socket and `block closed`, and `pictures.rex.test.ts` the rows and pictures after
one sent directly, one with no size in cells, one sent as a path and one the copy refuses.

## Measured costs

`corpus/verify/25-libghostty-mirror/cost.ts` (2026-12-18, Node 26.15.0, a 4-core Linux container): the server's own
mirror, history full with every cell written, median of five runs (slowest in brackets). The event loop is blocked
for all of each call.

| Work | 80x24 | 250x60 | 1000x1000 |
| --- | --- | --- | --- |
| Open: decode the snapshot (1.6, 5.1, 24 MB) | 9 ms (16) | 22 ms (22) | 108 ms (128) |
| Write four screens of output | 0.1 ms | 0.4 ms | 15 ms |
| `snapshot()`, primary screen | 2 ms (7) | 8 ms (9) | 35 ms (36) |
| `snapshot()`, alternate screen up | 11 ms (14) | 38 ms (40) | 229 ms (242) |

Brief 18's `cost.ts` against the vendored file, the same day: written out as VT with 5,000 lines of history in
3.2 ms, 6.5 ms and 32 ms; 5,000 lines into the history in 5, 8.5 and 35 ms; a snapshot encoded in 1.3, 3.4 and
15 ms; no other sequence over 7 ms. The xterm mirror took 39 ms, 119 ms and 393 ms for a snapshot with its
scrollback full (2026-12-09). The brief's targets (60 ms at 80x24 and 250x60, 150 ms at 1000x1000) hold for every
case but the alternate screen at 1000x1000, where the copy of the primary costs an encode (about 65 ms) and a
decode (about 70 ms) on top of the formatting. That case was dropped on 2026-12-20: a 4K pane comes to about 85 to 110 ms, and only sizes near the cap pass 150 ms ([the todo](../todos/alternate-screen-snapshot-at-large-sizes.md)).
Blocks over 2,000,000 cells, such as 5000x5000, keep no copy.
