---
summary: How Oriel's server reads a block's terminal stream and keeps its screen, as built by brief 04 on 2026-12-06. A DataStream per block opens a data connection (ticket, HELLO or RESUME), counts every raw byte for resumes, and starts over with a new ticket when Rex asks (at most one fresh HELLO per trigger). After the Ghostty snapshot it splits the stream into program bytes and rex1 messages. A BlockMirror (@xterm/headless) is seeded from the paged vt redraw. It keeps epochs and positions so a joining viewer gets snapshot() then since() with no gap, and it re-syncs once per trigger when output goes quiet. The StreamsManager holds one stream and one mirror per block however many holders. The limits are 5,000 lines of scrollback, 4 MiB of recent output, 4 MiB held while opening, and 64 KiB for a rex1 message's body. Brief 07 (2026-12-09) added the mirror's resize, theme and exit events in stream order, a limit of 3 start-overs a minute per block, and the measured cost of the worst sequences and of a snapshot at 80x24 to 5000x5000. Brief 18's spike (2026-12-16) measured Ghostty's prebuilt wasm as a replacement and recommends it.
updated: 2026-12-16
---

# Streams and the mirror

Code: `server/src/domain/rex/data-stream.ts` (the data connection), `server/src/domain/mirror/` (`block-mirror.ts`,
`bounded-counts.ts`, `streams.ts`), pure helpers in `server/src/lib/` (`handshake.ts`, `rex1.ts`, `screen-text.ts`), and the fake
Rex's data side in `server/src/testing/fake-rex-data.ts`, which encodes Rex's side of the handshake and the rex1
messages with `server/src/testing/rex-wire.ts`. Rex's side of each detail is in
[rex-api.md](rex-api.md); the control client they build on is in [rex-client.md](rex-client.md). The browser
reaches a block through the viewers feature ([viewers.md](viewers.md)).

## The stream's life

1. `StreamsManager.acquire(sessionId, blockId)` opens one stream per block, whatever the number of holders. It
   attaches the session through the `SessionModel` (safe to repeat), calls `data.connect` for a ticket, opens
   `/api/data` and sends HELLO within 5 s.
2. After WELCOME every binary message is stream bytes. The **snapshot** (Ghostty's binary format) is counted and
   never parsed; it ends at the first nonce-marked `resize`. From then on the `Rex1Splitter` splits the rest into program bytes and `resize`, `theme` and `child_exited` messages. Only `ESC _ rex1;<nonce>;` opens a message, and any other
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
error; a redraw the mirror can't write is logged and handled as a failed `format`; a screen text it can't compare is
logged and that check dropped; an update xterm refuses (a resize, a serialise) is logged and the mirror redraws at
the next quiet moment. Not caught: a throw inside xterm's own parser, which runs on xterm's timer; the one input
known to cause it, a huge repeat, is refused (see "Counts a program sends" below), and fuzzing found no other.

## The mirror's guarantees

- One `@xterm/headless` terminal per block, at the size of the latest `resize`. When the snapshot ends it reads
  `format` in vt form (every `extra_*`, paged with `max_bytes` 983,040 and `blob_read` by byte offset), writes it
  into a fresh terminal, then writes every program byte that arrived during the call (a duplicated line at
  worst, never a lost escape sequence) and swaps it in at once, without waiting for those bytes to parse: a block
  opened under steady output goes live without waiting for a pause. Program bytes are written as bytes, so UTF-8 split across chunks works.
- **Epochs and positions.** Each seed starts a new epoch; `startOver()` (a new stream, item 5 above) also moves it. A position is the
  number of program bytes since the seed. `onOutput` delivers `{ epoch, position (where the data starts), data }`.
- **Joining without a race.** `snapshot()` captures the epoch and position, then serialises inside a write
  callback (waiting for the write queue to empty never ends under a flood), and resolves to `{ cols, rows, data,
  epoch, position }` (the whole bounded scrollback, modes and alternate screen; null while opening).
  `since(epoch, position)` returns the bytes after it, or null for another epoch, a position ahead of the
  output, or one older than the recent-output buffer. A viewer restores `data`, then applies `since`.
- A re-seed emits `onRedraw(epoch)`; a viewer asks for a new snapshot.
- If the first `format` fails or the control connection is down, the mirror stays `opening`, holds at most 4 MiB
  of program bytes (past that it drops them) and seeds again on the next control `reset` that resumed, or at the
  next quiet moment after output arrives (no timer runs while nothing happens, so a dead Rex costs no retries).
- A live mirror whose re-seed fails stays `live` in the same epoch: the program bytes held during the call are
  applied in order and announced, and the check runs again the same way, at the next quiet moment after output or
  on a control `reset` that resumed.
- Past xterm's write limit (about 50 MB waiting to parse), the mirror drops the output xterm refuses, without
  moving the position or announcing it, logs once, and redraws from Rex at the next quiet moment; a `snapshot()`
  asked for meanwhile is answered from the redraw.
- The headless terminal's answers to queries (device attributes and status reports, DA and DSR) go nowhere: nothing subscribes to its `onData`.
- Theme and `child_exited` are kept (`theme()`, `exitCode()`) and announced (`onTheme`, `onExit`) when they
  arrive, in order with the output. A `resize` while live is announced (`onResize`) when the mirror takes it,
  between the output before and after it; one that arrives during a seed is covered by the redraw that follows.
- **Counts a program sends.** xterm 6.0.0 accepts a CSI count up to 2,147,483,647, and a few sequences loop or
  copy that many times inside its parser, on its own timer, out of reach of the mirror's error handling. At that
  count, scroll up and down (`S`, `T`), insert and delete lines (`L`, `M`) and tab forward and back (`I`, `Z`)
  block the event loop for minutes to hours. A repeat (`REP`, `b`) after a cell with a million combining marks
  throws a RangeError that stops the server. Each mirror terminal (`bounded-counts.ts`) lowers the `S`, `T`, `L`
  and `M` counts to the screen's rows and the `I` and `Z` counts to its columns before xterm runs them, which
  leaves the same screen. It refuses a repeat whose copy (the count times the length of the cell before the
  cursor) exceeds the screen's cell count or 65,536, and then compares its screen with Rex's at the next quiet
  moment. Every other count costs xterm the same at any size (measured 2026-12-06). The bytes that viewers get
  from `since()` and `onOutput` are the program's own, so a browser's xterm.js needs the same bounds.

## The quiet re-sync

A trigger is a stream's first seed or a `resize`. After a trigger, once output has been quiet for 300 ms, the
mirror reads `format` as text and compares the last rows of both (trailing empty rows and trailing spaces dropped
on each side, so a screen that is not full compares equal; `server/src/lib/screen-text.ts`). If output arrives or another trigger fires during a check, the mirror discards that check and waits for the next quiet moment. If the screens differ it
re-seeds from the vt redraw, once: the re-seed arms one more read that only logs a difference (a full check
instead if it dropped output past the 4 MiB held during the call). A screen that still differs is left until the
next trigger. Output that never goes quiet is checked when it stops.

## Limits

| Limit | Value |
| --- | --- |
| Scrollback in the mirror | 5,000 lines |
| Recent-output buffer for `since` | 4 MiB |
| Program bytes held while opening | 4 MiB |
| A `rex1` message's body, after `ESC _ rex1;<nonce>;` | program bytes past 64 KiB, or at any ESC but `ESC \` |
| Output waiting for xterm to parse | 50 MB (xterm's own); past it, dropped until a redraw |
| Quiet period | 300 ms |
| HELLO and its reply | 5 s |
| Fresh HELLOs per block | 3 in 60 s; the next waits |
| A count for `S`, `T`, `L`, `M` | the screen's rows |
| A count for `I`, `Z` | the screen's columns |
| A repeat (`REP`) | its count times the cell's length, up to the screen's cells or 65,536; past that, refused and checked |

## Tests

`npm run check` runs the fake-Rex tests: every handshake message, the splitter at every chunk boundary, every
close in the table, the exact resume count (the fake refuses a wrong one with 0x03 or 0x05), one stream for two
holders, restarts after a reset, the seed and the re-sync, and the counts: each oversized `S`, `T`, `L`, `M`,
`I` and `Z` is done in under a second with the screen xterm gives any count past the screen, and the
million-mark repeat is refused with nothing escaping and a check against Rex; a theme, an exit and a live resize
announced in order with the output, a resize during a seed left to the redraw, and a fourth start-over within a
minute waiting and logging. `npm run test:rex` also runs a block of
`live.rex.test.ts` against the real Rex: a test session, `seq 1 300`, a mirror equal to Rex's text once quiet, a
dropped data socket resumed with the same epoch, more output, and the stream ending as `block closed` when the
session is destroyed.

## Measured costs

`corpus/verify/07-viewers/parse-cost.ts` (2026-12-09, Node 24.24.0, a Linux container) feeds a mirror with
5,000 lines of scrollback. Each cell is the time until the write's callback; the event loop was blocked for
nearly all of it.

| Work | 80x24 | 250x60 | 1000x1000 | 5000x5000 |
| --- | --- | --- | --- | --- |
| Seed: a fresh terminal and a full-screen redraw | 6 ms | 13 ms | 24 ms | 441 ms (231 ms blocked) |
| DECALN (`ESC # 8`) | 1 ms | 4 ms | 4 ms | 74 ms |
| `REP` 65,535 (the bound's ceiling); a full-screen `REP` is refused at once | 2 ms | 1 ms | 2 ms | 5 ms |
| ED 2 (erase the screen) | 1 ms | 5 ms | 6 ms | 156 ms |
| EL 2 on every row | 1 ms | 2 ms | 6 ms | 86 ms |
| SU by the row count (scroll the screen away) | 2 ms | 2 ms | 18 ms | 385 ms |
| A full screen of text | 0 ms | 2 ms | 10 ms | 237 ms |
| `snapshot()` of the screen | 3 ms | 5 ms | 77 ms | 3,880 ms, 1.3 GiB |
| `snapshot()` with the scrollback full | 39 ms | 119 ms | 393 ms | not run |

No sequence blocks for 100 ms at 1000x1000, so none needed a new bound. The snapshot does: its cost grows with
the cells it serialises, scrollback included (6 million characters at 1000x1000). Rex sizes a block up to
5000x5000, where one snapshot blocks for about 4 s; [a todo](../todos/snapshot-cost-at-large-sizes.md) holds the
finding.

## libghostty instead (brief 18)

Brief 18's spike (2026-12-16, [spike-libghostty-mirror.md](spike-libghostty-mirror.md)) decoded Rex's snapshot with
Ghostty's prebuilt `ghostty-vt.wasm` and followed the stream with no redraw: no row differed from `format` in any
case, floods included. Against xterm measured the same day on the same machine, every cost was lower once warm; the
5000x5000 screen was written out in 250 ms and 50 MB (3.9 s and 1.3 GiB above). Ghostty bounded every count listed
above by itself. Its verdict is to replace this mirror; the code above is unchanged, and so is
[decisions.md](decisions.md) until the owner decides.
