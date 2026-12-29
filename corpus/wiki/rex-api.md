---
summary: What Oriel needs to know about Rex's API, read from Rex's own protocol document on 2026-12-06 (Rex 1.0.1 in WSL, API revision 31; the document is byte-identical to 0.1.0-preview.27's). Where the server listens and who it admits (unix socket, peer uid; the Windows pipe's SQOS rule), the control connection (hello, requests, events, attach), data connections (ticket, HELLO/WELCOME/REJECT, one per client per block, resume), the terminal stream (Ghostty snapshot, nonce-marked rex1 resize/theme/child_exited), terminal.format's vt redraw as the way around decoding the snapshot, the mouse and wheel payloads of block.event, found by a probe on 2026-12-16, what brief 18's spike found about the snapshot the same day (Ghostty's prebuilt wasm decodes it, it ends exactly at the marker, it carries Rex's 64 MiB history limit), what Rex tells the programs in its sessions, found by brief 19 on 2026-12-17 (TERM=xterm-rex, Kitty graphics answered OK, a picture's bytes passed on unchanged and its pixels kept in the snapshot but not in the vt redraw), and the program status and title reads and events, probed by brief 20 on 2026-12-18 (OSC 7501, reads work unattached and don't wake an idle terminal, attaching is read only, destroy needs the session attached), and the calls that open, close, rename and split windows, with the finding of 2026-12-29 that the active window and the focused block are shared by every client of a session.
updated: 2026-12-29
---

# Rex's API, as Oriel uses it

The source of truth is the server's own document: `curl --unix-socket <socket> http://localhost/llms.txt`
(about 6,200 lines). Over a unix socket any host name works. `GET /api/help` returns every method's JSON
Schema. This page holds only what Oriel's design depends on; check the document before relying on a detail.

## Where it listens, who it lets in

- Rex 1.0.1 (the `rex` .deb) in WSL listens on `$XDG_RUNTIME_DIR/rex/server.sock`, in a `0700` folder, and
  admits clients by peer credentials: the connecting process must run as the same uid. `rex server status`
  prints the endpoint. systemd's user unit `rex.socket` holds the socket, so it survives server restarts.
- Rex Server for Windows listens on `\\.\pipe\rex-<user SID>` and admits only clients that open it with
  `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION`. Node's pipe client can't, and gets HTTP 403
  `{"error":"connection was not classified by its listener"}` (tried 2026-12-06). This is why Rex runs in
  WSL for Oriel ([decisions.md](decisions.md)).
- The only other listener is Rex's own Tailscale one. Oriel never opens a listener on Rex.

## The control connection

One WebSocket at `GET /api/control`, subprotocol `rex.control.v1`, one JSON object per text message.

- Within 5 s send `hello` with `api_revision: 31` and a `client` (`kind`, `name`, `version`); the server
  answers `welcome` with the agreed revision and a `reconnect_token` (never log it). Send the newest token
  in a later hello to continue the same client after a drop.
- The welcome's `client` object holds `id`, `reconnect_token` and `resumed`; `limits.max_message_bytes` (at least
  65,536, 1 MiB here) is the largest message either way. A request over it closes the connection with 1009, so
  check the size first. Keep the hello under 512 bytes and uncompressed.
- Requests: `{"type":"request","id":"<unique>","method":"…","payload":{…}}`; responses carry the id and a
  `payload` or an `error`. Events arrive unasked. Skip unknown message types.
- A connection must attach before using a session (the terminal's `program_status` and `title` reads are the
  exception, and `session.destroy` answers `conflict` 409 for a session it hasn't attached). `session.bootstrap` (watch everything and attach to
  named sessions, returning server status) is what an app sends first. Only `session.attach` or
  `session.bootstrap` lets a connection open data connections or claim blocks; `session.attach_all` alone
  does not.
- Block methods are called as the block's creator name plus the method, such as
  `com.superlogical.terminal.format`, with `session_id`, `block_id` and the method's arguments under `args`.
- Events carry a `seq` (1, 2, … per connection, reset to 1 after a reconnect); a response's `seq` is the last
  event queued when the request started. Events with a `seq` at or below it are already in the result. A
  session's own events arrive wrapped in `session_event`; `session_created`, `session_destroyed` and
  `session_moved` are top-level.
- `session.attach` is safe to call again (same `client_id`, fresh view), and `session.bootstrap` with
  `attach_session_ids: []` attaches nothing and returns `attach_all.sessions` and `attached_sessions: []`.
- A client that drops without a close frame is kept for 60 s, still attached; a close frame ends it at once.
  With a good token the welcome has `resumed: true`; events in the gap are lost.
- `client_prompt_requested` goes to every app and the first answer ends it everywhere. An app that cannot show
  one replies `client.reply` with `not_supported`, which removes only that app; Oriel does
  ([rex-client.md](rex-client.md)).
- Ping the server every 120 s; three unanswered pings count as a drop.
- Close codes: 1008 `no common API revision: ...` (stop), 1008 `event backlog exceeded` (reconnect and read
  state again), 1001 `keepalive timeout`, 1002/1003/1007 protocol errors, 1009 oversize.

## Windows and splits (brief 41, 2026-12-29)

**The active window and each window's focused block belong to the session: one client's choice is everybody's.** Tried
with two connections on one `oriel-test-` session of a scratch Rex server (1.0.1). `session.focus_window` or
`session.focus_block` (`{revision}`) from the first moved the second's view, which also got `active_window_changed`. So
Oriel sends neither. Typing, the mouse and a resize in a block of another window moved nothing. Closing the active
window or the focused block moves every client to a neighbour.

| Call, each with `session_id` | What Oriel sends | Answer |
| --- | --- | --- |
| `session.new_window` | `layout`, `focus: false` (without it every client switches), `idempotency_key` | `{window_id, block_ids, revision}` |
| `session.new_split` | `anchor_id` (a block), `direction`, `side: "after"`, `layout`, `focus: false`, `idempotency_key` | `{anchor_id, block_ids, split_ids, revision}` |
| `session.set_window_label` | `window_id`, `label` (an empty one gives Rex's own name back) | `{revision}` |
| `session.close_window`, `block.close` | `window_id`, or `block_id` with `keep_last` (refuses a window's only block) | `{revision}`, `block.close` with `block_id` |

An id of the wrong form is `bad_request`, not `not_found`. Rex closes a session's last window and keeps the session,
empty; Oriel refuses that itself ([access.md](access.md#the-routes-for-tabs-and-panes)).

## Data connections and the terminal stream

1. `data.connect` with `session_id`, `block_id`, `data_ref_id: "terminal"`, `subprotocol:
   "rex.data.terminal.v1"` returns a 16-byte ticket (base64url), single use, 60 s, same user only.
2. Open `GET /api/data` with that subprotocol and send HELLO (17 bytes: `0x01` + ticket) within 5 s.
3. WELCOME (32 bytes: `0x81`, reconnect token, 3 zero bytes, resume window in ms, 64-bit channel nonce) or
   REJECT (`0x82` + reason). After WELCOME every binary message is stream bytes, 1 to 65,536 at a time.

**One data connection per client per block** (REJECT `0x02`). Oriel's server is one client, so it opens one
stream per block and fans it out to every viewer.

After a REJECT the server closes the connection with 1002, 1008, 1011 or 1013 and the reason `data handshake
rejected`, so a client branches on the reason, not the code, and ignores that close once it has handled the
REJECT. Reasons: `0x01` unknown, expired or used ticket or token; `0x02` already connected; `0x03` stream
unavailable or a RESUME counted too few bytes; `0x05` malformed, or a RESUME counted too many; `0x06` failed;
`0x07` wrong subprotocol. A HELLO uses up its ticket even when refused, and a refused RESUME ends the stream.
Closing a data connection with 1000 ends its stream; any other close leaves it waiting for a RESUME. Checked
live on 2026-12-06: `session.destroy` closes a block's stream with 4000 `block closed`.

A dropped connection can RESUME within 60 s with the latest token and the exact count of stream bytes used.

The stream is:

- a **snapshot** in Ghostty's binary format (`GHOSTSNP` v1, "meant for terminal emulators built on
  Ghostty"; decoding it takes libghostty-vt, about 19,000 lines of Zig, or Ghostty's prebuilt `ghostty-vt.wasm`),
  then
- a nonce-marked **resize** (`cols`, `rows`, cell size, `owner`), then a **theme** unless every colour is
  built in, then
- the program's output, with **rex1 messages** `ESC _ rex1;<nonce>;<json> ESC \` placed where safe: `resize`,
  `theme` (foreground, background, cursor, palette changes, `scheme`), `child_exited`. Skip a rex1 message
  whose nonce doesn't match (a program printed it) and any unknown type.

## What the snapshot holds (brief 18, 2026-12-16)

Checked with Ghostty's prebuilt `ghostty-vt.wasm` (`tip`, 1.1.1-dev+5d1dc62) against Rex 1.0.1
([spike-libghostty-mirror.md](spike-libghostty-mirror.md)):

- It decodes, and the decoded terminal equals `format` text row for row: a shell, `vi` with the main screen behind
  it, a 96,000-row history, 250x60 and 1000x1000.
- The decoder stops exactly at the first nonce-marked `resize`: nothing lies between the snapshot and the marker.
- It carries Rex's own history limit: 64 MiB, no line limit, about 96,000 rows of `seq` output at 80 columns. A
  snapshot of that is about 870 KB.
- Every snapshot seen had its parser at ground. A decoder restores an unfinished sequence into the terminal's
  parser itself, so the bytes after the snapshot are written straight after it.

## What Rex tells a program (brief 19, 2026-12-17)

Asked from inside `oriel-test-19-` sessions ([terminal-features.md](terminal-features.md)):

- The environment: `TERM=xterm-rex`, `COLORTERM=truecolor`, `TERM_PROGRAM=rex`, `TERM_PROGRAM_VERSION=1.0.1`, no
  `KITTY_*` or `GHOSTTY_*`, the same for a program Rex starts directly and for a login shell's. Rex's package (the `rex`
  .deb) installs the `xterm-rex` terminfo entry.
- Rex answers queries itself: the Kitty graphics query `OK` (raw pixels, a PNG file `t=f`, a temporary file `t=t`),
  XTVERSION `rex 1.0.1`, DA1 `ESC [ ? 62 ; 22 c` (no sixel), DA2 `ESC [ > 1 ; 0 ; 0 c`, the Kitty keyboard query
  `ESC [ ? 0 u`. Its cells were 8x16 pixels with no client sizing the block and after Oriel's page sized it; the
  `resize` Oriel sends carries no cell size.
- A picture's APC `G` sequences reach the data stream byte for byte as the program wrote them. Rex's snapshot keeps
  the picture's decoded pixels; `format` vt doesn't carry the picture, only the rows it covers.

## Program status and titles (brief 20, 2026-12-18)

Programs report their state with OSC 7501, and Rex keeps the reports per terminal block. Claude Code writes
`ESC ] 7501 ; state=<state>:app=claude-code[:id=<id>][:kind=<kind>][:progress=<n>][:title=<b64>][:msg=<b64>] ST`;
`state=clear` (with an optional `:id=`) removes a record. A shell `printf` of the same bytes is enough for a test.

- Reads: `com.superlogical.terminal.program_status` answers `{records}` (the root record has no `id`) and
  `com.superlogical.terminal.title` answers `{title, owner?}`. Both work on a session the connection hasn't
  attached. An unknown block answers `not_found` 404, an unknown session `session_not_found` 404.
- Events, inside `block_event` (`{block_id, creator_name, name, payload}`): `program_status_changed`
  `{id ("" for the root), record, reason: "report"}`, where a record has `state`, `kind`, `progress`, `app`,
  `effective_app`, `title`, `msg`, `updated_at` and `owner`; `program_status_removed` `{ids, reason}` with reason
  `clear`, `child_exited`, `reset`, `prompt`, `foreground` or `evicted`; `title_changed` `{title, owner?}`.
- Seen on Rex 1.0.1: a root `done` stays after the shell's prompt returns when the shell sends no OSC 133 prompt
  mark; a child record (`id=sub`) went with reason `foreground`; `state=clear` removed `[""]` with reason `clear`.
- Probed on an idle `oriel-test-` terminal holding 400,000 lines (Rex at about 61.6 MB): five reads each of
  `program_status` and `title` left Rex's memory unchanged, where `modes` added 8 kB and `format` text about 11 MB,
  so the two reads don't wake an idle terminal.
- Attaching is read only: a second connection bootstrapping with the session in `attach_session_ids` and reading
  its status and title changed nothing for the first (size, owner, view, revision); the first saw only
  `client_connected` and `client_disconnected`. Oriel's server now attaches every session
  ([session-status.md](session-status.md)).

## Drawing a terminal without decoding the snapshot

`com.superlogical.terminal.format` with `format: "vt"` and the `extra_*` options returns escape sequences that
redraw the screen and scrollback with colours, modes and cursor (over 960 KiB, read the rest with
`blob_read`). Upstream's plan named this as the fallback to its libghostty mirror: skip the snapshot by its
framing, paint from `format`, then pass the live output on. Measured by brief 01
([spike-rex-from-a-container.md](spike-rex-from-a-container.md)): the race is 1-3 ms at ordinary rates
and 200+ ms under a flood with a large scrollback.

Limits found there: a control response over 1 MiB fails with `too_large` (status 413), and `format` always
returns the whole scrollback, with no line limit. So read `format` with `max_bytes` (at most 983,040). Its
reply holds `content`, plus an `id` when more remains. Then call `com.superlogical.terminal.blob_read` with
`id`, `offset` (in bytes) and `max_bytes` until its reply says `eof`. Each reply holds `data`, `total` and
`eof` and never ends inside a character. Rex keeps results for about 5 minutes. Text form trims trailing
empty rows, so compare a screen by its last non-empty rows.

## Typing

Bytes flow only from Rex in a data connection. Typing goes over the control connection:
`com.superlogical.terminal.write` for text and `client.key` for keys.

## The mouse and the wheel

`block.event` takes `mouse` and `wheel` events, but neither `/llms.txt` nor `/api/help` gives their payloads, and
`rex events --json` on the session shows no input events. Found on 2026-12-16 (Rex 1.0.1, API revision 31) in an
`oriel-test-` session running a program that turns on mouse reporting and prints what it reads, with candidate
field names tried one at a time until Rex accepted them and the program printed the report:

- `mouse`: `{ action, button, buttons, x, y, pixel, mods }`. `action` is `press`, `release` or `motion`;
  `button` is `left`, `right`, `middle` or `four` to `eleven` (`unknown` for motion); `buttons` maps each button
  still held after the event to `true` (null for none; motion with one held is a drag); `x` and `y` are the cell,
  counted from 0 at the block's top-left; `pixel` is `{ x, y }` in pixels or null; `mods` is written as a key's,
  `shift+ctrl`. Left press at `x: 10, y: 2` reached the program as `ESC [ < 0 ; 11 ; 3 M`, a drag with left held as
  `32`, a release as `m`, `shift+ctrl` with the right button as `22`, a middle drag as `33`, a right drag with `alt` as `42`.
- `wheel`: `{ delta_x, delta_y, delta_z, delta_mode, x, y, mods }`. `delta_mode` is `pixel`, `line` or `page`; a
  positive `delta_y` scrolls down. **One report per event, whatever the size:** 1 line, 3 lines, 10 or 120 pixels
  and a page each wrote one `65` (down; `64` up, `67` for `delta_x`). A sender counts the notches itself.
- Rex writes a report the way the program asked: SGR with mode 1006, the old `ESC [ M` bytes without it, and
  nothing for an event the program's mode doesn't take (motion with no button held under 1002).
- **The wheel in a full-screen program without mouse reporting reaches nothing**, though `modes` shows 1007
  (alternate scroll) on: a sender turns it into arrow keys itself. A `wheel` at a shell prompt wasn't tried;
  Oriel's page keeps the wheel there.
- Refused with `bad_request`: an unknown `action` (`unknown mouse action "bogus"`), an unknown `delta_mode`, a
  string for `x`. Accepted and ignored: an unknown `button` or modifier, and any other field. A negative `x` is
  accepted and writes nothing; a cell past the screen is moved to its edge. So Rex's refusals don't catch a
  sender's mistakes: Oriel bounds the payloads itself ([viewers.md](viewers.md)).
- `format` with `extra_modes` restored the modes a program set before anyone watched (seen: 1002, 1006 and 1049),
  so a mirror seeded from it knows the program wants the mouse.
