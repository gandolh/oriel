# 03 — Rex client: the control connection

## Context

Oriel's server is one Rex client. This brief builds its control connection: connect over Rex's unix
socket, call methods, receive events, survive drops and a Rex that isn't up yet, and keep a model of
the sessions and the views of the ones it has attached. No data streams (brief 04) and nothing in the
browser yet.

Read `corpus/wiki/rex-api.md` first, then Rex's own document for every detail it doesn't cover
(`curl --unix-socket "$XDG_RUNTIME_DIR/rex/server.sock" http://localhost/llms.txt`; the sections
"The Control Connection", "Event Reference" and the methods named below). Brief 01's spike script
`corpus/verify/01-rex-from-a-container/stream.mjs` has a working hello and request helper to start from.
Where the code goes follows the code-structure skill and `corpus/wiki/architecture.md`.

## Files you OWN

- `server/src/domain/rex/` (new): the client, the session model, their types
- `server/src/lib/` files you add for pure helpers (id making, backoff, message size)
- `server/src/testing/fake-rex.ts` (new) and the tests beside the code
- `server/src/features/health/` and the health schema in `shared/src/api.ts` (the `rex` field);
  `server/src/app.ts`, `server/src/server.ts` and `server/src/config.ts` only to create, pass and close
  the client
- `package.json` scripts (`test:rex`), `vitest` config only to keep `test:rex` out of `npm run check`
- `corpus/wiki/rex-client.md` (new)

## Files you must NOT touch

- `web/` (the page doesn't change in this brief)
- `src/`, `build.zig`, `tools/`, `docs/`, `design/`
- Any Rex session you didn't create (root CLAUDE.md, the Rex rule)

## What to do

1. **Connect.** `ws` over the socket at `REX_SOCKET`, path `/api/control`, subprotocol
   `rex.control.v1`. Send `hello` with `api_revision: 31` and `client: { kind: "app", platform: "web",
   name: "Oriel", version }` (the server's own version). Keep `welcome`'s `limits.max_message_bytes`
   and `reconnect_token`. **The token is never logged**, not even at debug level.
2. **Calls.** `call(method, payload, { timeoutMs })` returns the payload or throws a `RexError` carrying
   Rex's `code`, `message` and `status`; ids are unique per connection; a call that would pass the
   message limit fails locally without being sent (Rex would close the connection with 1009). The
   response's `seq` is returned with the payload. `callBlock(sessionId, blockId, method, args)` calls
   `com.superlogical.terminal.<method>`. A call in flight when the connection drops fails with a
   distinct `RexDisconnected` error; nothing is retried automatically (Rex may have run it).
3. **Events.** Decode `{ type: "event", seq, payload }`; unwrap `session_event` into the session id and
   its inner event; skip unknown types. Combine results with events as the document's "Combining Results
   With Events" says (hold events that arrive before a response, drop those at or below its `seq`).
4. **Requests aimed at Oriel.** Answer `client_call_requested` and `client_perform_requested` at once
   with `client.reply` and `error.code: "not_supported"`. **Never answer `client_prompt_requested`:**
   the first answer from any app ends the prompt on every app, so a refusal from Oriel would close the
   owner's prompt in Rex.app. Ignore it and its `client_prompt_ended`.
5. **Staying connected.** Ping on Rex's own schedule (120 s) and treat three unanswered pings as a drop.
   On a drop without a close frame, or a socket that is missing or refuses (`ENOENT`, `ECONNREFUSED`:
   Rex isn't up yet), reconnect with a capped backoff (about 0.5 s doubling to 10 s, with jitter) and send
   the last token. Whether `welcome.resumed` is true or false, events in the gap are lost: emit a
   `reset` so the session model reads its state again. With `resumed: true` the client is still
   attached, so it reads state again without attaching twice; with `false` it is a new client and
   starts over. Check the notes for `session.bootstrap` and `session.attach` in Rex's document for what
   a second call on an attached connection does before relying on either. Handle the close codes in the document's table:
   `no common API revision` stops retrying and reports `incompatible` with Rex's reason; `event backlog
   exceeded` reconnects and resets; the protocol-error codes are logged as bugs and reconnect.
   `close()` sends a close frame, which ends the client at once.
6. **State.** The client reports `connecting`, `ready`, `rex-down` (with the last error) or
   `incompatible`. `GET /api/health` adds `rex: { state, apiRevision? }`.
7. **Session model.** Once ready: `session.bootstrap` with `event_scope: "all"` and
   `attach_session_ids: []` (attach none at start). Keep the sessions list (id, label) from its
   `attach_all` and the `session_created`, `session_destroyed`, `session_moved` and
   `session_label_changed` events. `attach(sessionId)` calls `session.attach` and keeps that session's
   view; `session_view_changed` with a revision above the kept one reads `session.view` again, coalesced
   so a burst of changes costs one read. On `reset`, bootstrap again and re-attach the sessions that
   were attached (or, after a resume, reads `session.list` and each attached session's `session.view`).
   Consumers subscribe to changes of the list and of each view.
8. **Fake Rex for tests** (`server/src/testing/fake-rex.ts`): a `ws` server on a unix socket in a temp
   folder that speaks hello/welcome (with `resumed`), answers scripted methods, pushes events, drops the
   connection without a close frame, and closes with a chosen code.
9. **Live check against the owner's Rex**, `npm run test:rex`, not part of `npm run check`: connect,
   bootstrap, create a session labelled `oriel-test-<random>` with one shell window, attach, see its
   window and block in the view, see `session_view_changed` after `session.new_window` (or
   `session.set_label` if that is simpler); drop the socket without a close frame (`terminate()`), see the
   client reconnect with its token, get `resumed: true` and read the view again; then destroy the
   session, see `session_destroyed`, and close with a close frame. It touches no other session, and
   destroys its own even when an assertion fails.
10. **`corpus/wiki/rex-client.md`:** what the client guarantees (state, reset, what is never retried),
    how prompts are handled and why, how to run `test:rex`.

## Acceptance

- `npm run check` passes, with fake-Rex tests for: call and error mapping; an over-limit call failing
  locally; unknown events skipped; `session_event` unwrapped; events before a response combined by
  `seq`; reconnect with the token (`resumed` true and false both emit `reset`); a missing socket that
  appears later reaching `ready`; `incompatible` stopping the retries; perform and call requests refused,
  prompts left unanswered; the reconnect token absent from every log line the tests capture.
- `npm run test:rex` passes against Rex in WSL, and `rex session list` (or `session.list`) shows the same
  sessions before and after it.
- With `REX_SOCKET` pointing at a missing file, `npm run dev` starts and `/api/health` reports
  `rex.state: "rex-down"`; pointed back, it reports `ready` without a restart.
- `bash corpus/lint.sh` passes.

## Outcome (2026-12-06)

Built in the commits "server: Rex control client and session model, with a fake Rex for tests" and "server:
connect to Rex at start, report it in /api/health, add test:rex". `npm run check` passes with fake-Rex tests for
every line of the first acceptance item. `npm run test:rex` passed against Rex in WSL and `rex session list`
was identical before and after. With `REX_SOCKET` pointing at a missing link, a built-from-source server
(`node --import tsx src/server.ts` on a spare port) reported `rex-down`, and after the link pointed at Rex it
reported `ready` without a restart. The page and `web/` are untouched.

Deviations and findings:

- Rex's document puts `reconnect_token` and `resumed` inside the welcome's `client` object, not at the top
  level as the brief reads; the code follows the document.
- A session's `session_event` wrapper holds label and view changes; `session_destroyed` is read from the wrapper
  or from its own `session_id`, whichever carries it.
- `session.attach` is safe to repeat, so a resumed client could also have re-attached; the model instead reads
  `session.list` and `session.view`, as the brief says.
- Events are held per state call and dropped by a `covers` predicate (the session's events for a view, the
  list events for a list), not globally, so a view read never drops another session's events.
- `client_prompt_requested` is ignored as the brief says, although Rex's text says `not_supported` removes only
  this app from a prompt. Recorded in wiki/rex-client.md.
- `RexClient.dropConnection()` exists so the live test can cut the socket without a close frame.
- `ws` 8.23.1 and `@types/ws` 8.18.2 were added to the server.
- The test:rex test needs `tsc -b shared` first, which the script does.

Not covered by a test: three unanswered pings (the fake's socket answers every ping). The controller still has
to check: the `npm run dev` leg of the third acceptance line (the builder ran the server alone on a spare port,
not through Vite), and `npm run service:update` later, which puts the Rex connection into the stable service.
