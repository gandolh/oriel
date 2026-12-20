---
summary: Oriel's Rex control client as built by brief 03 on 2026-12-06. A RexClient in server/src/domain/rex/ holds one WebSocket to Rex's unix socket and reports connecting, ready, rex-down (with the last error) or incompatible. Calls fail with RexError (Rex's code, message, status), RexDisconnected (the connection dropped, never retried), or a local request_too_large. Events are unwrapped and combined with state results by seq. Every welcome emits a reset so the SessionModel reads its state again; since 2026-12-18 it attaches every session, read only. client_call, client_perform and prompt requests are refused with not_supported, which takes only Oriel out of a prompt. Also the fake Rex in tests, and how to run npm run test:rex against the owner's Rex.
updated: 2026-12-18
---

# The Rex client

Code: `server/src/domain/rex/` (`client.ts`, `sessions.ts`, `types.ts`, `errors.ts`), pure helpers in
`server/src/lib/` (`backoff.ts`, `ids.ts`, `message-size.ts`), the test stand-in in
`server/src/testing/fake-rex.ts`. Rex's side of every detail is in [rex-api.md](rex-api.md).

## What `RexClient` guarantees

- **State.** `getStatus()` is `connecting`, `ready`, `rex-down` (with `lastError`, such as `ENOENT` or
  `ECONNREFUSED`) or `incompatible` (with Rex's close reason). `onState` fires on each change.
  `GET /api/health` reports `rex: { state, apiRevision? }`; the error text stays off the wire.
- **Starting is separate from building.** `start()` begins connecting; Rex not being up is not an error: the client retries with a capped backoff (0.5 s doubling to 10 s, jittered down by up to half) and reaches `ready`
  when the socket appears, with no restart. `close()` sends a close frame and ends the client at once.
- **Calls.** `call(method, payload, { timeoutMs })` returns the payload; `request` returns `{ payload, seq }`;
  `callBlock(sessionId, blockId, method, args)` calls `com.superlogical.terminal.<method>`. Failures:
  `RexError` (Rex's `code`, `message`, `status`; also local `timeout` 504 and `request_too_large` 413, the latter
  without sending, since Rex closes the connection with 1009 on an oversized request) and `RexDisconnected`
  in one of two kinds: `RexCallNotSent` (the client was closed or not ready when the call was made, so Rex never
  saw it) and `RexCallOutcomeUnknown` (the send failed, or the connection dropped or the client was closed with
  the call in flight, so Rex may have run it).
- **Never retried.** Rex may have run a call whose response was lost, so a dropped call fails and the caller
  decides after reading state.
- **State reads are retried, calls are not.** The `SessionModel` reads state in three places: after a reset, when
  an attached view changes and when a session moves. Each uses `retryWithBackoff` (`server/src/lib/backoff.ts`,
  the same 0.5 s to 10 s backoff as the reconnect) and runs until the read succeeds. A client that leaves `ready`
  or resets ends every pending retry, since the next reset reads everything again; a newer event for the same view
  or the list replaces the pending wait instead of running beside it. A `RexDisconnected` is not retried.
- **Events.** `onEvent` gets `{ seq, sessionId, type, payload }`; a `session_event` is unwrapped into its session
  id and inner event. Unknown message types are skipped; unknown event types are passed on and ignored by the
  model. A call made with the `stateRead` option (`covers`, `apply`) holds events while it is in flight, applies
  the payload first, then drops held events it covers with `seq` at or below the response's and delivers the rest.
- **Reset.** After every welcome, the first included, `onReset({ resumed })` fires, because events in the gap
  are lost (`seq` starts again at 1). Both `resumed: true` and `false` reset.
- **Drops.** A close without a frame, a missing socket, a hello with no welcome in 5 s, and three unanswered
  pings (sent every 120 s, Rex's schedule) all reconnect with the newest token. A welcome with no `client` entry
  clears the token, so the next hello carries none. The token is never logged: the
  client logs method names and state changes only, and a test checks the log lines.
- **Close codes.** 1008 `no common API revision` stops retrying (`incompatible`). 1008 `event backlog exceeded`
  and 1001 reconnect. 1002, 1003, 1007 and 1009 are logged as bugs in Oriel and reconnect.

## Requests aimed at Oriel, and prompts

`client_call_requested`, `client_perform_requested` and `client_prompt_requested` get an immediate `client.reply` with `error.code: "not_supported"`, and the client ignores `client_prompt_ended`. Rex's document says a
`not_supported` reply takes only that app out of a prompt while the other apps keep showing it, and an app
that stays silent leaves the action waiting until the prompt's timeout, which can be minutes. Brief 03 first
left prompts unanswered, on the wrong belief that any reply ended the prompt everywhere; the controller
changed it on review the same day. A later brief that shows prompts in the page answers them properly.

## `SessionModel`

Built on the client, it keeps the session list (id, label) and the views of attached sessions. On a reset
without resume it calls `session.bootstrap` (`event_scope: "all"`, `attach_session_ids` of the sessions it had
attached, none at first); on a resume the client is still attached, so it reads `session.list` and each
attached session's `session.view` and never attaches twice. A session that is gone after the gap is dropped.
A read that fails for any reason but a dropped connection (a Rex error such as `timeout`, or a payload it can't
read) is logged and run again with the client's backoff until it succeeds or the next reset replaces it; on a
resume, one session's failed view read doesn't stop the others, and the whole read runs again after them.
`session_view_changed` with a revision above the kept one reads `session.view`, one read at a time per session
so a burst costs one or two. `attach(id)` calls `session.attach`. Subscribe with `onSessionsChanged` and
`onViewChanged` (`view` is null when the session went away).

Since brief 20 (2026-12-18) it attaches every session it lists, in the background, so the status model can follow
every terminal ([session-status.md](session-status.md)). Attaching is read only: no ownership, no size. A failed
attach is tried again with the backoff, except after a dropped connection or for a session that is gone. The model
loads on the client's reset, so build it before `client.start()`: one built after the client is ready never
bootstraps and hears of no new session (a live test that did so left its session behind, since `session.destroy`
needs the session attached).

## Tests

- `npm run check` runs the fake-Rex tests: the fake speaks hello and welcome (with `resumed`), answers scripted
  methods, pushes events, drops connections without a close frame, and closes with a chosen code.
- `npm run test:rex` runs `server/src/domain/rex/live.rex.test.ts` against the real Rex at `REX_SOCKET` (default
  the `server.sock` in Rex's runtime folder); it is not part of `check`. It creates one session labelled
  `oriel-test-<random>` with a shell window, attaches, adds a window and sees the view change, cuts the socket and sees a resumed reconnect and reset, relabels the session and destroys it. If an assertion fails first, `afterAll` destroys it. It touches no other session. Compare `rex session list` before and after.

## Rex's lifetime

Rex 1.0.1 in WSL runs with `exit-empty: false`, so Oriel's standing connection doesn't keep a Rex alive
that would otherwise stop. `rex.socket` answers on the socket while Rex is stopped, so after
`rex server stop` Oriel's next reconnect starts Rex again, as any `rex` command would. To keep Rex
stopped, stop both units (`systemctl --user stop rex.socket rex.service`); the socket file goes away
and Oriel reports `rex-down` until it comes back.
