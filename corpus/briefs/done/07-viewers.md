# 07 — Viewers: the browser protocol, first screen, fan-out, resize, typing

## Context

Briefs 03 and 04 gave the server a control connection to Rex and one stream plus one headless mirror per open
block (`corpus/wiki/rex-client.md`, `corpus/wiki/streams-and-mirror.md`). Briefs 05 and 06 put every `/api` route
behind the Host, Origin, cookie and key checks (`corpus/wiki/access.md`). Nothing in a browser route reaches a
stream yet. This brief adds the first one: a WebSocket a page opens to view one block. It sends the block's
screen at once (from the mirror), then its live output, to as many viewers as hold the block, and forwards their
typing and size requests to Rex. The page's terminal (xterm.js, keys, paste UI) is brief 09; this brief ends at the
socket, tested from Node.

Folded in from `corpus/todos/viewers-notes-from-the-review.md` (all of it but the browser's CSI bound, which is
brief 09's) and the viewer item of `corpus/todos/mirror-and-session-redesign-notes.md` (live re-seeds: answered by
a fresh snapshot, item 6).

Rex's side of every call is in `corpus/wiki/rex-api.md` and in Rex's document (`curl --unix-socket
"$XDG_RUNTIME_DIR/rex/server.sock" http://localhost/llms.txt`): `client.key`, `block.event`, "Order of Requests",
`session.own_block`, and the `com.superlogical.terminal` methods `write`, `resize` and `size`.

### Calls made for this brief (2026-12-09, by the controller; the owner was away)

- **One WebSocket per viewed block**, at `GET /api/sessions/:sessionId/blocks/:blockId/view`. Binary frames
  are that block's program bytes, so nothing needs a block id inside a frame; a page showing four panes opens four
  sockets (brief 10). Rejected: one socket per page multiplexing blocks (a frame header and a routing table in
  both ends for no gain on loopback), and upstream rweb's socket that switches blocks with `open` (a switch races
  the output of the block it leaves).
- **Oriel never takes a block's ownership on its own.** A viewer's `resize` asks Rex for a size, which applies
  only while Oriel owns the block or no client does (Rex keeps it as Oriel's wish otherwise). Taking the block
  (`session.own_block` with `take`) happens only when a viewer sends `resize` with `claim: true`, which the page
  sends only on the owner's explicit request. Rex.app on another screen keeps its size otherwise. All of Oriel's
  viewers are one Rex client, so among them the latest request wins.
- **A session stays attached** once a viewer opened one of its blocks, until Oriel restarts. Attaching claims
  nothing; the sidebar (briefs 08 and 12) will want its events anyway, and detaching would race a viewer that
  opens again.
- **A slow viewer is redrawn, not buffered without limit:** past 4 MiB queued on its socket it gets no more
  output; once its socket has drained it gets a fresh snapshot.
- **Typing goes through one queue per block, one call at a time.** `client.key` and `block.event` run in order
  on Rex's side, but `terminal.write` does not, so text and keys from every viewer of a block are sent one after
  another, each waiting for Rex's answer (a unix socket round trip, well under a millisecond).

## Files you OWN

- `shared/src/viewer.ts` (new) and `shared/src/index.ts`: the protocol name, close codes and message schemas
- `server/src/features/viewers/` (new): the route, the per-block hub, the input queue, tests
- `server/src/domain/mirror/` (`block-mirror.ts`: add `onResize`, `onTheme`, `onExit`; tests)
- `server/src/domain/rex/data-stream.ts` and its test: the start-over rate limit (item 9)
- `server/src/app.ts`, `server/src/server.ts`: register `@fastify/websocket` and the feature, pass the streams
  manager and the client
- `server/src/testing/` (helpers for a WebSocket client and a fake Rex's `write`, `client.key`, `block.event`,
  `own_block`, `resize`), `server/src/features/viewers/live.rex.test.ts`
- `server/package.json` (`@fastify/websocket`, an exact pin), the lockfile
- `web/vite.config.ts` (`ws: true` on the `/api` proxy)
- `corpus/wiki/viewers.md` (new), `corpus/wiki/streams-and-mirror.md`, `corpus/wiki/access.md` (the viewer route
  in the gate), `corpus/wiki/architecture.md`

## Files you must NOT touch

- `web/src/` (the page's socket client and terminal are brief 09), `design/`, `vendor/`
- `server/src/plugins/access.ts` beyond what the route needs (nothing is expected: an upgrade under `/api` is
  already gated). A bare `server.on("upgrade")` handler is forbidden (`access.md`).
- Any Rex session you didn't create (root CLAUDE.md, the Rex rule)

## What to do

1. **Contract (`shared/src/viewer.ts`).** `VIEWER_PROTOCOL = "oriel.view.v1"`. Close codes: 1000 (the page
   closed), 1001 (Oriel is shutting down; reconnect), 1008 (a message Oriel can't read; don't reconnect), 1009
   (a message over 64 KiB), 4000 `block closed` (don't reconnect), 4001 `stream failed` (reconnect with a
   backoff), 4002 `too many viewers`. Messages as zod schemas, a discriminated union on `type`:
   - page to server, text frames: `input { data }` (at most 32 KiB, for `terminal.write`); `key { key, prefix? }`
     (`key` as `client.key` takes it: `key`, `mods`, `consumed_mods`, `text`, `unshifted_codepoint`, `composing`,
     `action`; `prefix` at most 8 strings); `paste { text }` (at most 32 KiB, a `block.event` paste); `resize {
     cols, rows, claim? }` (1 to 1000 each).
   - server to page: `state { state: "opening" | "live" | "closed", reason? }`; `snapshot { cols, rows, epoch,
     data, theme, exitCode }` (`data` is the serialised screen as a string; `theme` and `exitCode` may be null);
     `resize { cols, rows }`; `theme { ... }` (Rex's rex1 theme fields); `exited { code }`; `error { code,
     message }` (a call Rex refused or Oriel dropped; the socket stays open). Binary frames: program bytes, in
     order, continuing the last snapshot.
2. **The route (`server/src/features/viewers/`).** `@fastify/websocket` registered in `app.ts` before the
   features, with `maxPayload` 64 KiB, `handleProtocols` echoing only `oriel.view.v1` (never the key entry), its
   own `preClose` that closes every viewer with 1001 and then the WebSocket server, and a `closeTimeout` of 1 to
   2 s (code-structure, shutdown-and-timeouts). The route validates `sessionId` and `blockId` (printable ASCII,
   no `/`, at most 200 characters) with a schema, and refuses an upgrade without `oriel.view.v1` in
   `Sec-WebSocket-Protocol` with 400 before upgrading. The access gate already checks Host, Origin and cookie
   plus key (from the `oriel.key.<key>` entry) on the upgrade; prove it with `rawRequest` tests over a real
   socket (an upgrade with a wrong Origin, no cookie, no key, the key only in a header, is refused and no socket
   opens).
3. **The hub, one per viewed block.** The first viewer of a block creates its hub, which `acquire`s the block
   once from the `StreamsManager`; the last viewer to leave releases it. The hub forwards the handle's state to
   every viewer (`state`). At most 32 viewers per block and 256 in all; past that the upgrade completes and
   closes with 4002.
4. **First screen without a gap.** A viewer joins in a `joining` state. When the block is `live`, the hub takes
   one `snapshot()` for every viewer waiting (one serialise however many join at once), sends each the
   `snapshot` message, then `since(epoch, position)` as one binary frame, and from then on every `onOutput`
   chunk of that epoch past the viewer's position (never a byte twice, never a gap; a chunk that starts past the
   viewer's position means a gap, so the viewer re-joins). `since` returning null re-joins too.
5. **Redraws and resizes.** `onRedraw` sends every viewer through a fresh shared snapshot. The mirror emits
   `onResize(cols, rows)` in stream order (at the moment `resize()` takes the message while live and not seeding;
   while seeding the coming redraw covers it), and the hub sends live viewers an in-band `resize`; a resize
   that lands while a snapshot is pending makes that snapshot stale (`since` doesn't record sizes), so it is
   taken again. `onTheme` and `onExit` go out as `theme` and `exited`.
6. **Slow viewers.** Count each viewer's bytes queued (sent minus those whose `send` callback has fired). Past
   4 MiB the viewer is `behind`: no output, no `resize`; when its queue empties it re-joins (a fresh snapshot).
   Measure the cost of a snapshot of a full 5,000-line scrollback and record it.
7. **Typing and sizes.** `input` calls `com.superlogical.terminal.write` (`args.data`); `key` calls `client.key`
   with `session_id`, `block_id`, `key` and `prefix`; `paste` calls `block.event` with `{ type: "paste", payload:
   { text } }`; `resize` calls `com.superlogical.terminal.resize` (`columns`, `rows`), after
   `session.own_block` (`block_ids: [blockId]`, `mode: "take"`) when `claim` is true. One queue per block, one
   call at a time, in arrival order, bounded at 1 MiB of text or 256 entries; past that the message is dropped
   and its viewer gets `error { code: "busy" }`. A call that fails (`RexError`, `RexDisconnected`) sends its
   viewer `error` with Rex's code and is never retried (Rex may have run it). A message that doesn't parse
   closes that viewer with 1008.
8. **Ends.** The handle closing with `block closed` sends `state closed` and closes every viewer with 4000; an
   error end sends it and closes with 4001 (the page's reconnect acquires again, which restarts the stream).
   Oriel shutting down closes with 1001.
9. **Start-over limit (`data-stream.ts`).** A block whose stream starts over more than 3 times in 60 s (Rex
   welcoming and closing with 1013 straight away) waits until the oldest of those is 60 s old before the next
   fresh HELLO, logging once per wait. Measured on the monotonic clock.
10. **Parse cost before fan-out.** Measure, in a test that doesn't run in `check` (or a script under
    `corpus/verify/07-viewers/`), how long the mirror takes for DECALN (`ESC # 8`), a full-screen `REP`, and
    ED/EL at 1000x1000 and at 5000x5000, and how long a re-seed takes at those sizes. Record the numbers in
    `streams-and-mirror.md`. If one sequence blocks the event loop for more than 100 ms at 1000x1000, bound it as
    `bounded-counts.ts` does; past that size, write the finding into a todo.
11. **Dev proxy.** `web/vite.config.ts` proxies `/api` with `ws: true`, so the viewer socket works under
    `npm run dev`.
12. **Live check, `npm run test:rex`.** In an `oriel-test-<random>` session it creates, through the real route on
    a loopback port (`127.0.0.1` only, so it runs where `::1` is missing): two viewers join, both get a snapshot
    equal to Rex's text once quiet; one types `seq 1 50` and Enter with `input` and both see the output; a `key`
    (`key_c` with `ctrl`) interrupts `sleep 30`; a `resize` (no claim) on a block no one owns changes the size,
    and both viewers get `resize`; destroying the session closes both with 4000. The session list is the same
    before and after.
13. **`corpus/wiki/viewers.md`:** the route, the messages, the close codes, the join and slow-viewer rules, the
    typing queue, the ownership rule, and the limits. Update `architecture.md` (the feature, the dependency) and
    `access.md` (the route behind the gate, the echoed protocol).

## Acceptance

- `npm run check` passes (where `::1` exists; in a container without IPv6 the `listen` and link tests that bind
  `::1` cannot run, and only those may fail), with tests for: the schemas both ways and their bounds; the
  upgrade refused for a missing protocol, a wrong Origin, no cookie, no key, and the echoed protocol never
  holding the key; one acquire for two viewers and a release after the last; snapshot then output with no gap or
  overlap while output flows (bytes compared end to end); two viewers joining at once costing one serialise; a
  redraw re-snapshotting every viewer; an in-band `resize`, and a resize during a pending snapshot retaking it; a
  slow viewer cut off past 4 MiB and redrawn once drained while a fast one gets every byte; `input`, `key`,
  `paste` and `resize` (with and without `claim`) reaching the fake Rex in order; the queue's bound answering
  `busy`; a refused call answering `error` and the socket staying open; a bad message closing with 1008; 4000 on
  `block closed`, 4001 on an error end, 1001 on shutdown, 4002 past the viewer cap; the start-over limit.
- `npm run test:rex` passes against Rex and leaves the session list as it was.
- `bash corpus/lint.sh` passes.

## Outcome

Built 2026-12-09 (commits af12de6 to b809a48). See [viewers.md](../../wiki/viewers.md), and the measured costs in
[streams-and-mirror.md](../../wiki/streams-and-mirror.md).

- Contract in `shared/src/viewer.ts`; the feature in `server/src/features/viewers/` (`routes.ts`, `hubs.ts`,
  `hub.ts`, `viewer.ts`, `input-queue.ts`); the mirror's `onResize`, `onTheme` and `onExit`; the start-over limit
  in `data-stream.ts`; `ws: true` on the dev proxy; `live.rex.test.ts` for the viewers.
- `buildApp` now needs the `StreamsManager`; tests get an idle one from `idleStreams()` in `buildTestApp.ts`.
- Not as written: the key in an `X-Oriel-Key` header passes the gate on an upgrade too, since `access.ts` reads
  that header first for every request (a browser can't set it on an upgrade); `access.ts` was left alone. The
  door's refusals are tested with a `ws` client over a real socket rather than `rawRequest`.
- Found: `@fastify/websocket` answers 101 to an upgrade of any route past the gate and closes a route without
  `websocket: true` at once, so `access-target.test.ts` now expects 101 there. The typing queue's bound doesn't
  count the call in flight.
- Measured: no sequence blocks for 100 ms at 1000x1000, so no new bound; a snapshot with a full scrollback blocks
  119 ms at 250x60 and 393 ms at 1000x1000, and 3.9 s for the screen alone at 5000x5000:
  [todo](../../todos/snapshot-cost-at-large-sizes.md).
- Built in a Linux cloud container against Rex 1.0.1 installed from Superlogical's signed package, not in WSL:
  `npm run test:rex` passed 7 of 7, and `npm run check` passed but for the 9 tests that bind `::1`, which that
  container lacks. brief-board wasn't installed there, so progress wasn't posted to it.
