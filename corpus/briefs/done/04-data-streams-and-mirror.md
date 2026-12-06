# 04 — Data streams and the mirror

## Context

Brief 03 gave the server its control connection to Rex (`server/src/domain/rex/`, read
`corpus/wiki/rex-client.md`). This brief opens a block's terminal stream over a data connection and keeps
a server-side mirror of the block's screen, so brief 06 can show a browser tab the screen at once and then
its live output. No browser route touches Rex in this brief (the sign-in, brief 05, comes first).

The design is settled ([decisions.md](../../wiki/decisions.md), "No Ghostty on the server"): one
`@xterm/headless` terminal per open block, seeded from Rex's `terminal.format` vt redraw when the stream's
Ghostty snapshot ends, fed every live byte after it, and re-synced from `format` when output goes quiet.
Brief 01 measured why (`corpus/wiki/spike-rex-from-a-container.md`), and its script
`corpus/verify/01-rex-from-a-container/stream.mjs` has a working HELLO/WELCOME parser, the paged
`formatAll()` with every `extra_*` option, and the screen comparison (`fidelity()`). The protocol is in
`corpus/wiki/rex-api.md` and in Rex's own document (`curl --unix-socket "$XDG_RUNTIME_DIR/rex/server.sock"
http://localhost/llms.txt`), sections "Data Connections", "Handshake Messages", "The Terminal Stream",
"Resuming a Data Connection", "When a Data Connection Closes", and the `format` and `blob_read` methods.

## Files you OWN

- `server/src/domain/rex/` (the data connection beside the control client; `index.ts` exports)
- `server/src/domain/mirror/` (new): the block mirror and the streams manager
- `server/src/lib/` files you add: the handshake encoder/decoder and the rex1 splitter (pure)
- `server/src/testing/fake-rex.ts` (add `/api/data`), tests beside the code, `server/src/domain/rex/live.rex.test.ts`
- `server/package.json` (add `@xterm/headless` 6.0.0 and `@xterm/addon-serialize` 0.14.0, exact pins), the lockfile
- `server/src/server.ts` and `server/src/app.ts` only to create and close the manager
- `corpus/wiki/streams-and-mirror.md` (new), `corpus/wiki/rex-api.md` for new Rex facts

## Files you must NOT touch

- `web/`, `shared/` (no browser protocol yet), the health feature
- `src/`, `build.zig`, `tools/`, `docs/`, `design/`
- Any Rex session you didn't create (root CLAUDE.md, the Rex rule)

## What to do

1. **Handshake (pure, `lib/`).** Encode HELLO (17 bytes: `0x01`, the 16 ticket bytes decoded from
   base64url) and RESUME (25 bytes: `0x02`, the 16-byte token, the u64 LE count of stream bytes used);
   decode WELCOME (exactly 32 bytes: `0x81`, token, 3 zero bytes, u32 LE resume window in ms, u64 LE
   nonce at offset 24, never zero) and REJECT (`0x82`, reason byte). The nonce stays a `bigint`; the
   rex1 prefix uses it in decimal.
2. **rex1 splitter (pure, `lib/`).** Turns stream chunks into an ordered list of program bytes and
   `rex1` messages (`ESC _ rex1;<nonce>;<json> ESC \`), whatever the chunk boundaries. A message with the
   wrong nonce stays in the program bytes (a program printed it; xterm.js ignores APC). Unknown `type`s
   and bad JSON are skipped. An opened `ESC _ rex1;` with no `ESC \` within 64 KiB is released as program
   bytes, so a program can't make the server buffer without limit.
3. **Data connection (`server/src/domain/rex/`).** For an attached session: `data.connect` (`data_ref_id:
   "terminal"`, `subprotocol: "rex.data.terminal.v1"`), WebSocket at `/api/data` with that subprotocol over
   the same socket, HELLO within 5 s, then WELCOME or REJECT. Keep the latest token.
   **Two counters, never merged:** the RESUME count is every raw byte received after WELCOME, on every
   connection of the stream (the snapshot, rex1 messages, bytes the splitter still holds); the mirror's
   `position` (item 6) counts program bytes only. Handle the close table and the REJECT reasons:
   - a drop without a close frame, or 1001 with reason `keepalive timeout`: RESUME with the exact count
     inside the resume window;
   - 1001 with reason `data provider canceled` (the same status, so branch on the reason): no RESUME;
     start over with a new ticket once the control client is `ready`;
   - 1013 `data reconnect required`, a refused RESUME, or REJECT `0x01`: a new ticket and a HELLO (a fresh
     snapshot follows, so the mirror is seeded again);
   - REJECT `0x02` (already connected): RESUME if a token is held;
   - 1000: the stream ended; 4000 `block closed`: ended for good; `data provider unavailable` (1008) and
     `data provider failed` (1011): ended with an error.
   A fresh HELLO is tried at most once per trigger: if it is refused too, the stream ends with an error
   and isn't retried until something new happens (a control `reset`, a new `acquire`), so a loop can't
   burn tickets against the owner's Rex. After the control client's `reset` with `resumed: false`, every
   open stream starts over with a new ticket. Closing on purpose sends close 1000.
4. **Snapshot end.** Bytes up to the first nonce-marked `resize` are the Ghostty snapshot: counted,
   never parsed. A fresh HELLO starts a new snapshot; a RESUME doesn't.
5. **The mirror (`server/src/domain/mirror/`).** One `@xterm/headless` terminal per open block, at the size of
   the latest `resize` message, with a bounded scrollback (5,000 lines, a constant). When the snapshot
   ends: read `format` in vt form with every `extra_*` option, paged with `max_bytes` 983,040 and
   `blob_read` (offset in bytes) until `eof`; write it into a fresh terminal; then write the program bytes
   that arrived during the call (the spike's method A: at worst a duplicated line, never a lost escape
   sequence). Then every program byte. A `resize` resizes the mirror; keep the latest `theme` and the
   `child_exited` exit code. If `format` fails or the control connection is down while stream bytes keep
   coming, the mirror stays `opening`, holds at most 4 MiB of program bytes (past that it drops them and
   only waits), and seeds again on the next `reset` or the next quiet moment. The headless terminal
   answers queries in the program's output (DA, DSR) through its `onData`; nothing subscribes to it, so
   those replies go nowhere (Rex's own terminal answers the program).
6. **Joining without a race.** Each seed starts a new `epoch`; each program byte the mirror has parsed
   has a `position` within it (program bytes since the seed). `snapshot()` is taken inside a write
   callback (waiting for the write queue to drain never ends under a flood) and resolves to `{ cols,
   rows, data, epoch, position }` (`@xterm/addon-serialize`, the whole bounded scrollback, modes and
   alternate screen); `since(epoch, position)` returns the program bytes after it from a bounded buffer of
   recent output (4 MiB), or refuses a stale epoch or a position that is too old; `onOutput` delivers new
   bytes with their epoch and position. A re-seed emits `onRedraw` with the new epoch, so a viewer asks
   for a new snapshot.
7. **Quiet re-sync.** A trigger is a fresh stream's seed or a `resize`. After a trigger, once output has
   been quiet for 300 ms, compare the mirror's visible screen with `format` in text form (as the spike's
   `fidelity()` does: Rex's text trims trailing empty rows); a check during which any output arrived is
   thrown away and waits for the next quiet moment. If the screens differ, re-seed from the vt redraw and
   emit `onRedraw`. **One re-seed per trigger:** a re-seed doesn't arm another check, and a screen that
   still differs is logged and left until the next trigger (xterm.js and Ghostty can disagree on some
   screens; re-reading the whole scrollback every 300 ms would be worse). Output that never goes quiet
   (a flood) is checked when it stops.
8. **Streams manager (`server/src/domain/mirror/`).** `acquire(sessionId, blockId)` attaches the session through
   the session model if needed, opens one stream per block whatever the number of holders, and returns a
   handle to the mirror and its state (`opening`, `live`, `closed` with a reason); `release()` closes the
   stream with 1000 when the last holder lets go. Nothing acquires a block yet outside tests.
9. **Fake Rex.** Serve `/api/data`: `data.connect` tickets, HELLO/RESUME checks (the fake verifies the
   RESUME count), WELCOME/REJECT, a scripted snapshot and resize, chunked output, drops without a close
   frame, and the close codes above; answer `format` and `blob_read` from a script.
10. **Live check, `npm run test:rex`.** In an `oriel-test-<random>` session it creates: acquire its block,
    type `seq 1 300` and Enter with `terminal.write`, and once quiet the mirror's screen equals `format`'s
    text; drop the data socket without a close frame, see a RESUME continue the stream, print more, and
    compare again; destroy the session and see the stream end as `block closed`. The session list is the
    same before and after.
11. **`corpus/wiki/streams-and-mirror.md`:** the stream's life (ticket, snapshot, resume, start over,
    end), the mirror's guarantees (positions, snapshot and `since`, redraws), the re-sync rule and the
    limits (scrollback, recent-output buffer, the 64 KiB rex1 guard).

## Acceptance

- `npm run check` passes, with tests for: every handshake message both ways; the splitter at every chunk
  boundary of a sample stream, a wrong nonce kept as bytes, unknown types skipped, the 64 KiB guard; the
  snapshot end; a drop resumed with the exact raw count (the fake refuses a wrong one); `keepalive
  timeout` resumed and `data provider canceled` started over; 1013 and a refused RESUME starting over
  with a new ticket and a new seed; a refused fresh HELLO ending with an error and no retry; 4000 ending
  the stream; REJECT `0x02` resumed; one stream for two holders, closed with 1000 after the last
  release; streams restarted after a control reset with `resumed: false`; a failed seed held within its
  cap and seeded on the next reset; the seed plus live bytes; `snapshot()` then `since(epoch, position)`
  with no gap or overlap while output flows, and a stale epoch refused; a quiet re-sync that re-seeds
  once when the screen differs (and not again for the same trigger), doesn't when it matches, and throws
  away a check that output interrupted.
- `npm run test:rex` passes against Rex in WSL and leaves the session list as it was.
- `bash corpus/lint.sh` passes.

## Outcome (2026-12-06)

Built as written, in code commits per layer: handshake codec and rex1 splitter (`server/src/lib/`), the data
connection and the fake Rex's `/api/data`, the block mirror, the streams manager wired into `server.ts` and
`app.ts` (`buildApp` takes an optional `streams` and closes it before the Rex client), and the live check. The
design is in `corpus/wiki/streams-and-mirror.md`; new Rex facts are in `rex-api.md`.

Deviations and findings:

- Rex's document has a close the brief omits: after a REJECT the connection closes with 1002, 1008, 1011 or
  1013 and the reason `data handshake rejected`. The stream branches on the reason and ignores that close once
  the REJECT is handled; otherwise a 1013 would cause a second fresh HELLO.
- Other REJECT reasons: on a HELLO, any reason but `0x02` (with a token held) ends the stream with an error; on a
  RESUME, any reason counts as a refused RESUME and gets the one fresh HELLO.
- The fresh-HELLO limit counts a fresh HELLO whose connection closes before its reply too, unless the control
  client is down, in which case the stream waits for the next control reset.
- The mirror re-seeds once per trigger, then arms one more read that only logs if the screens still differ
  (the brief says such a screen is "logged and left").
- The screen comparison aligns by the last non-empty rows of both sides (`server/src/lib/screen-text.ts`), not by padding
  the top as the spike did, so an idle shell does not re-seed for nothing.
- While opening, a failed seed retries on a control `reset` that resumed, or at a quiet moment after output
  arrives; no timer runs on its own, so a dead Rex costs no retries.
- `DataStream.dropConnection()` and `StreamsManager.dropConnection()` exist for the live test.
- The earlier brief's files were not Prettier-formatted, so `npm run check` failed `format:check`; a separate
  commit formats them (no other change).
- `@xterm/headless` 6.0.0 and `@xterm/addon-serialize` 0.14.0 are pinned in `server/package.json`; both are
  default-imported (CommonJS).

Not built: a rate limit on a stream that is welcomed and then closed with 1013 at once.

The controller still has to check: `npm run service:update` later (it puts the stream code into the stable
service; nothing opens a stream there yet, as no route acquires one), and `rex session list` before and after
`npm run test:rex`.
