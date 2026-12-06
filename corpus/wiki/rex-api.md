---
summary: What Oriel needs to know about Rex's API, read from Rex's own protocol document on 2026-12-06 (Rex 1.0.1 in WSL, API revision 31; the document is byte-identical to 0.1.0-preview.27's). Where the server listens and who it admits (unix socket, peer uid; the Windows pipe's SQOS rule), the control connection (hello, requests, events, attach), data connections (ticket, HELLO/WELCOME/REJECT, one per client per block, resume), the terminal stream (Ghostty snapshot, nonce-marked rex1 resize/theme/child_exited), and terminal.format's vt redraw as the way around decoding the snapshot.
updated: 2026-12-06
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
- A connection must attach before using a session. `session.bootstrap` (watch everything and attach to
  named sessions, returning server status) is what an app sends first. Only `session.attach` or
  `session.bootstrap` lets a connection open data connections or claim blocks; `session.attach_all` alone
  does not.
- Block methods are called as the block's creator name plus the method, such as
  `com.superlogical.terminal.format`, with `session_id`, `block_id` and the method's arguments under `args`.

- Events carry a `seq` (1, 2, ... per connection, reset to 1 after a reconnect); a response's `seq` is the last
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
- Ping the server every 120 s; three unanswered pings is a drop.
- Close codes: 1008 `no common API revision: ...` (stop), 1008 `event backlog exceeded` (reconnect and read
  state again), 1001 `keepalive timeout`, 1002/1003/1007 protocol errors, 1009 oversize.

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
  Ghostty"; decoding it takes libghostty-vt, about 19,000 lines of Zig), then
- a nonce-marked **resize** (`cols`, `rows`, cell size, `owner`), then a **theme** unless every colour is
  built in, then
- the program's output, with **rex1 messages** `ESC _ rex1;<nonce>;<json> ESC \` placed where safe: `resize`,
  `theme` (foreground, background, cursor, palette changes, `scheme`), `child_exited`. Skip a rex1 message
  whose nonce doesn't match (a program printed it) and any unknown type.

## Drawing a terminal without decoding the snapshot

`com.superlogical.terminal.format` with `format: "vt"` and the `extra_*` options returns escape sequences that
redraw the screen and scrollback with colours, modes and cursor (over 960 KiB, read the rest with
`blob_read`). Upstream's plan named this as the fallback to its libghostty mirror: skip the snapshot by its
framing, paint from `format`, then pass the live output on. Measured by brief 01
([spike-rex-from-a-container.md](spike-rex-from-a-container.md)): the race is 1-3 ms at ordinary rates
and 200+ ms under a flood with a large scrollback.

Limits found there: a control response over 1 MiB fails with `too_large` (status 413), so read `format`
with `max_bytes` (at most 983,040) and then `com.superlogical.terminal.blob_read` (`id`, `offset` in
bytes, `eof`) until the end; and `format` always returns the whole scrollback, with no line limit. A `format` reply holds `content`, and
`id` only when more remains; `blob_read` takes `id`, `offset` (bytes) and `max_bytes` and returns `data`, `total`
and `eof`, never ending inside a character. Results are kept about five minutes. Text form trims trailing empty
rows, so compare a screen by its last non-empty rows.

## Typing

Bytes flow only from Rex in a data connection. Typing goes over the control connection:
`com.superlogical.terminal.write` for text and `client.key` for keys.
