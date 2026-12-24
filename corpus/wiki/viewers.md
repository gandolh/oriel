---
summary: How a page views one Rex block, as built by brief 07 on 2026-12-09. One WebSocket per block at GET /api/sessions/:sessionId/blocks/:blockId/view, protocol oriel.view.v1, behind the access gate. A hub per viewed block acquires it once from the StreamsManager and gives each viewer a shared snapshot, then every output byte past it, with no gap and no overlap. A viewer more than 4 MiB behind gets no output until its socket drains, then a fresh snapshot. Typing (input, key, paste), focus and size requests go to Rex through one queue per block, one call at a time; Oriel takes a block's ownership only on a resize with claim. The mouse and the wheel go to Rex as block events through the same queue, a waiting move replaced by the newer (brief 15, 2026-12-16). Since brief 25 (2026-12-18) the snapshot is taken synchronously from the libghostty mirror, the first binary frame carries any unfinished sequence first, and a block too large to keep is reported as opening with the reason too_large and its size. The messages both ways, the close codes (1000, 1001, 1008, 1009, 4000, 4001, 4002), the limits and the tests.
updated: 2026-12-25
---

# Viewers

Code: `shared/src/viewer.ts` (the protocol's name, close codes, bounds and message schemas) and
`server/src/features/viewers/`: `routes.ts` (the route), `hubs.ts` (the registry and the caps), `hub.ts` (one per
viewed block), `viewer.ts` (one per socket), `input-queue.ts` (one per block). The stream and mirror under each
hub are in [streams-and-mirror.md](streams-and-mirror.md); the calls Rex takes are in [rex-api.md](rex-api.md).
The page's terminal that uses it is in [terminal.md](terminal.md) (brief 08, 2026-12-09).

## The route

`GET /api/sessions/:sessionId/blocks/:blockId/view`, a WebSocket through `@fastify/websocket`, so the upgrade
passes the access hook like any route ([access.md](access.md)): Host, Origin, the cookie, and the key from a
`Sec-WebSocket-Protocol` entry `oriel.key.<key>`. Then the route itself:

- `sessionId` and `blockId` are printable ASCII without `/`, at most 200 characters; anything else is 400.
- The upgrade must offer `oriel.view.v1` in `Sec-WebSocket-Protocol`, or it gets 400 and no socket opens.
- The answer echoes `oriel.view.v1` only, never the key entry.
- A plain GET of the path, past the gate, is 404.

`app.ts` registers the plugin with a 64 KiB `maxPayload`, no compression, a 1.5 s `closeTimeout` (how long a
closing socket waits for the page's close frame) and its own `preClose`, which closes every viewer with 1001 and
then the WebSocket server. An upgrade of any other route that passes the gate is answered 101 and closed at once:
that is how the plugin treats a route without `websocket: true`.

## Messages

Text frames are JSON, one message each, a union on `type`. Binary frames go one way: the block's program bytes,
in order, continuing the last snapshot.

| Page to Oriel | Rex call |
| --- | --- |
| `input { data }`, 1 to 32 KiB of text | `com.superlogical.terminal.write` with `data` |
| `key { key, prefix? }`: `key` as Rex takes it (`key`, `mods`, `consumed_mods`, `text`, `unshifted_codepoint`, `composing`, `action`), `prefix` at most 8 strings | `client.key` |
| `paste { text }`, 1 to 32 KiB | `block.event` with `{ type: "paste", payload: { text } }` |
| `focus { action }`, `in` or `out` (added by brief 08) | `block.event` with `{ type: "focus", payload: { action } }` |
| `mouse { action, button?, buttons, x, y, mods }` (added by brief 15): `action` `press`, `release` or `motion`; `button` `left`, `middle` or `right`, named by a press or release and by no motion; `buttons` those held after it; the cell 0 to 999 each; `mods` from `shift`, `ctrl`, `alt`, `super` | `block.event` with `{ type: "mouse", payload: { action, button, buttons, x, y, mods } }`: a motion's `button` is `unknown`, `buttons` an object of `true`s or null, `mods` joined as `shift+ctrl` |
| `wheel { direction, x, y, mods }` (added by brief 15): one notch, `up` or `down` | `block.event` with `{ type: "wheel", payload: { delta_x: 0, delta_y: ±1, delta_mode: "line", x, y, mods } }` |
| `resize { cols, rows, claim? }`, 1 to 1000 each | `com.superlogical.terminal.resize` (`columns`, `rows`), after `session.own_block` (`mode: "take"`) when `claim` is true |

| Oriel to page | When |
| --- | --- |
| `state { state, reason?, cols?, rows? }` | On joining and on every change of the block's stream: `opening`, `live`, `closed`. `opening` with the reason `too_large` and the block's size (added by brief 25): the block is over 2,000,000 cells and the server keeps no copy; the page says "This terminal is too large to show (5000 × 5000)." Each new size while too large sends another. |
| `snapshot { cols, rows, epoch, data, theme, exitCode }` | The screen and history as VT (`data`, a string); `theme` and `exitCode` may be null. The binary frames after it continue it; the first starts with any sequence the program left unfinished. |
| `resize { cols, rows }` | The block's size changed, in order with the output |
| `theme { theme }` | Rex sent a new theme (`foreground`, `background`, `cursor`, `palette`, `scheme`, each may be null) |
| `exited { code }` | The block's program exited |
| `error { code, message }` | A call Rex refused (its code), `busy`, `rex_unavailable` or `internal`; the socket stays open |

## Close codes

| Code | Reason | The page should |
| --- | --- | --- |
| 1000 | The page closed | |
| 1001 | Oriel is shutting down | reconnect |
| 1008 | A message Oriel can't read (not JSON, not in the union, or binary) | not reconnect |
| 1009 | A message over 64 KiB (closed by `ws` itself) | not reconnect |
| 4000 | `block closed`: the block closed, or Rex answered 404 to `session.attach` or `data.connect`, so the session or block is gone | not reconnect |
| 4001 | `stream failed` | reconnect with a backoff; a new viewer acquires the block again, which restarts the stream |
| 4002 | `too many viewers` | not reconnect |

## A hub per viewed block

The first viewer of a block creates its hub, which `acquire`s the block once; the last viewer to leave releases
it, and the registry drops the hub at once, so the next viewer starts a new one (its queue waits for the old one's
last calls). A hub closing all its viewers
(4000, 4001) ends the same way. Past 32 viewers on a block or 256 in all, the upgrade completes and closes with
4002.

**Joining without a gap.** A viewer joins as `joining` and gets the current `state`. Once the block is `live`, the
hub takes one `snapshot()` for every viewer waiting (one formatter call however many join at once, synchronous, so
nothing arrives while it runs) and sends each the `snapshot` message, then the snapshot's continuation and
`since(epoch, position)` as one binary frame, then every `onOutput` chunk of that epoch
past the viewer's position. A chunk that starts past the position (a gap), one from another epoch, or `since`
returning null sends the viewer back to `joining`. A redraw (`onRedraw`) sends every viewer through a fresh
shared snapshot.

**Sizes, themes and exits in order.** The mirror announces a live resize when `resize()` takes it, between the
output before and after it; during a seed the redraw that follows covers it instead. Live viewers get `resize`,
`theme` and `exited` in that order with the bytes. A `resize` and a `snapshot` carry `cell`, the size of Rex's cell in
pixels, where it isn't 8x16: it says how many cells a picture sent without a size covers.

**Slow viewers.** Each viewer counts the bytes queued on its socket (sent, minus those whose send callback has
fired). Past 4 MiB, plus the size of the snapshot it was last sent, the viewer is `behind`: it gets no output and
no `resize`. When its queue empties it joins again and gets a fresh snapshot. A fast viewer of the same block
gets every byte meanwhile.

## Typing and sizes

All of a block's viewers share one queue, and the queue makes one call at a time, in arrival order, each waiting
for Rex's answer: `client.key` and `block.event` run in order on Rex's side, `terminal.write` does not, so a key
must not overtake text sent before it. The queue holds at most 256 entries or 1 MiB of text, not counting the
call in flight; past that the message is dropped and its sender gets `error { code: "busy" }`. A mouse move only says
where the pointer is now: one still waiting at the end of the queue is replaced by the newer, and a full queue drops a
move without an error, so moves never crowd out a key or a click (the page also sends at most 60 a second). A call that fails
is never retried, since Rex may have run it: a `RexError` sends Rex's code and message, a call the control connection
lost (never sent, or sent with no answer) sends `rex_unavailable`, anything else is logged and sends `internal`.

**A page that goes away** can't say that its focus is gone, so Oriel does (brief 37, 2026-12-25). Each viewer remembers
the last focus it said that the queue took. When one that said `in` closes and no other viewer of the block has the
focus, Rex gets one `focus` `out`, past the queue's bound if need be. When the last viewer leaves, the queue drops what
waits, and the `out`, the page's own if it still waited, is the one thing that goes, after the call under way. A new hub
for the block waits for that before its first call, so a reload is always `out`, then `in`. A failed stream (4001) gives
the focus back too. Nothing is said when the block closed or Oriel shuts down. If Rex refuses the `out`, the log gets a line.

**Ownership.** Oriel never takes a block on its own. A `resize` asks Rex for a size, which Rex applies only while
Oriel owns the block or no client does; otherwise Rex keeps it as Oriel's wish and the other client (Rex.app on
another screen) keeps its size. Only `resize` with `claim: true`, which the page sends on the owner's explicit
request, calls `session.own_block` with `take` first. All of Oriel's viewers are one Rex client, so among them
the latest request wins. A session stays attached once a viewer opened one of its blocks, until Oriel restarts.

_Revisited by the owner on 2026-12-09:_ the page claims a block when the owner types into it (tmux's "latest"
rule since 3.1), so the screen being typed on fits; opening or looking never claims. Another client showing the
same block resizes then. Brief 08 built it on `resize` with `claim: true` ([terminal.md](terminal.md)). Facts behind it: the
client that creates a block owns it, an owner whose connection drops loses the block until it reconnects
(`block_owner_changed` says why), and a size request from a client that doesn't own the block waits.

## Limits

| Limit | Value |
| --- | --- |
| A message from the page | 64 KiB (1009 past it) |
| `input` and `paste` text | 32 KiB |
| A `resize` | 1 to 1000 columns and rows |
| Viewers | 32 per block, 256 in all (4002 past them) |
| Queued on one viewer's socket | 4 MiB plus its last snapshot, then redrawn when drained |
| The typing queue | 256 entries or 1 MiB of text per block (`busy` past them); one waiting mouse move |
| A mouse or wheel cell | 0 to 999 columns and rows |
| Waiting for the page's close frame | 1.5 s |

What a snapshot costs grows with the cells it holds, history included: with 5,000 lines of history full, 2 ms at
80x24, 8 ms at 250x60 and 35 ms at 1000x1000, and 11 ms, 38 ms and 229 ms with the alternate screen up (measured
2026-12-18; the table is in [streams-and-mirror.md](streams-and-mirror.md)). The hub shares one snapshot among the
viewers joining together.

## Tests

`npm run check` runs `hubs.test.ts` against a fake viewer socket and stub streams over a real libghostty mirror (one
acquire for two viewers and the release after the last, one snapshot for two joins, a join at once with later resizes
as messages, an unfinished sequence sent before the bytes that finish it, the primary screen then the alternate one,
`too_large` with its size and the snapshot once the block shrinks (added by brief 25), every byte end to end while output flows, a redraw, an
in-band resize, a slow viewer cut off and redrawn while a fast one keeps up,
typing in order, the focus of a page that goes away, with each call to Rex held back by hand (brief 37), the mouse and the wheel in Rex's shapes, a waiting move replaced and moves past the bound dropped
without an error (added by brief 15), `busy`, a refused call, `rex_unavailable`, 1008, 4000, 4001, 4002 and 1001), and
`routes.test.ts` over a real loopback socket with the fake Rex (each refusal at the door, the bad ids, the echoed
protocol, the 404, two viewers seeing the screen and the output and typing reaching Rex, a viewer redrawn from Rex once quiet after a
Kitty picture with a second viewer getting the same rows, 4000, 4002, and 1001 on shutdown within 3 s). `npm run test:rex` runs `live.rex.test.ts` against the real Rex, on `127.0.0.1` only: in an
`oriel-test-` session it creates, two viewers' screens equal Rex's text once quiet, `seq 1 50` typed with `input`
reaches both, ctrl-c as a `key` interrupts `sleep 30`, a `resize` without a claim reaches both as `resize`, one
with `claim: true` makes Oriel the block's owner (added by brief 08), and destroying the session closes both with
4000. Brief 15 added a second session in which `cat -v` turns on SGR mouse reporting, and a click and a Ctrl notch sent
as `mouse` and `wheel` reach it as `^[[<0;11;3M^[[<0;11;3m^[[<81;4;5M`. The session list is the same before and after.
