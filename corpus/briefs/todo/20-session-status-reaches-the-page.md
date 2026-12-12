# Task 20: Session status reaches the page

**Depends on:** [13](13-the-mirror-has-one-way-to-fail.md), which changes `sessions.ts` too. If brief 18's verdict supersedes 13, nothing.

**Builder:** Opus: a server model, a new socket behind the access gate, and the page's session list moving off a poll.

**Before you start:** run `brief-board guide`.

## Context

Rex knows what the program in each terminal is doing: programs report working, blocked, done and so on with OSC 7501, and Claude Code does. Oriel's server already receives those reports from Rex, but reads none of them, and the page learns about sessions by asking every 5 seconds. This brief keeps each session's status and its terminal's title on the server and pushes them to the page as they change.

Two later briefs use it: the avatars ([23](23-avatars-on-the-message-box.md)) and the planned brief that shows status in the sidebar, the tab's title and its icon. This brief shows nothing new on the page.

## What is known (checked 2026-12-12)

- `server/src/domain/rex/sessions.ts` calls `session.bootstrap` with `event_scope: "all"`, so every block event of every session already reaches the server. Nothing handles them.
- The terminal's block events, from `block_creator.list` on Rex 1.0.1:
  - `program_status_changed`: `{ id, record, reason }`. The record has `state` (`idle`, `working`, `done`, `blocked`, `error`; an unknown one counts as `idle`), plus `kind` (a blocked program waits for `permission`, `question` or `auth`), `progress`, `app`, `effective_app`, `title`, `msg`, `updated_at` and `owner`. The id is `""` for the root record.
  - `program_status_removed`: `{ ids, reason }`, with reasons `clear`, `child_exited`, `reset`, `prompt`, `foreground` and `evicted`.
  - `title_changed`: `{ title, owner }`.
- The methods `com.superlogical.terminal.program_status` (every record) and `com.superlogical.terminal.title` read the current values.
- Claude Code (2.1.337 on this machine) writes `ESC ] 7501 ; state=<state>:app=claude-code[:id=<id>][:kind=<kind>][:progress=<n>][:title=<base64>][:msg=<base64>] ST`. `state=clear` (with an optional `:id=`) removes a record, and `ESC ] 7501 ; ?` is its probe. A test can print these with `printf`.
- A probe in an `oriel-test-` session on 2026-12-12: a root `done` printed by the shell survived a prompt mark and was still there 20 seconds later. A child process's `working` record outlived the child by 4 seconds or more and was gone after the prompt mark. So Rex's records can't tell "finished, and not looked at yet".
- Oriel attaches only the sessions the page opened (`attached` in `sessions.ts`). Events arrive for every session anyway, but a call that takes a `session_id`, such as `program_status`, `title` or `session.view`, needs the session attached. Rex's document says `modes`, `ports` and `program_resume_records` don't wake an idle terminal, and says nothing either way for `program_status` and `title`.
- The status rule settled in the 2026-12-09 grill ([status.md](../../wiki/status.md)): a session shows its most urgent block (blocked, then error, working, done) until a program reports another state.
- `web/src/features/sessions/useSessions.ts` polls `/api/sessions` every 5 s (`POLL_MS`), and `useOpenSession.ts` opens a session. The viewer socket carries the per-origin key as a protocol entry (`KEY_PROTOCOL_PREFIX` in `shared/src/api.ts`).

## Decisions

All settled. None is open.

- **Every session is attached, read only.** `session.bootstrap` gets every session's id in `attach_session_ids`, and a `session_created` attaches the new one. Attaching takes no ownership and sends no resize. Step 1 checks that it changes nothing another client of the session sees.
- **The server keeps each block's records and title.** It reads `program_status` and `title` once when it first learns of a block, and again after a control `reset`, then follows the three events. Step 1 checks, on an idle `oriel-test-` terminal, whether those two reads wake it. If they do, the server skips the first reads and starts each block idle and untitled, and the next event sets them.
- **A block's state is its most urgent record**: blocked, then error, working, done, idle. A session's state is its most urgent block's state.
- **Finished, not seen.** When a session leaves `working` or `blocked` for anything else (`done`, `idle`, `error`, or no record at all), it shows `done`, or `error` if that is its state, with `unseen: true`. That way it doesn't matter whether a program ends its turn with `done` or `idle`. It keeps showing that even after Rex removes the records, until a program in the session reports `working` or `blocked` again, or the page says the owner has seen it (`POST /api/sessions/:sessionId/seen`). It lives on the server, so two tabs agree. A server restart forgets it.
- **When the page says seen:** when the owner opens the session, and when a session that is already open finishes while the page is visible and has focus. If it finishes while the page is hidden or unfocused, the page says seen at the next `visibilitychange` or `focus` that finds the session still open.
- **Pushed, not polled.** One WebSocket at `GET /api/events`, protocol `oriel.events.v1`, behind the same gate as the viewer socket, with the key as a protocol entry. On open it sends the whole list, then one message per changed session, at most 4 a second per session, the latest winning. The 5 s poll goes. The page reconnects after 1, 2, 4, then 10 s, as the viewer socket does, and keeps showing the last list meanwhile.
- **What a session carries:** `id`, `label`, `focusedTitle` (the focused block's terminal title), `state`, `kind`, `msg`, `progress`, `app`, `unseen` and `updatedAt`. Titles and messages are a program's text. Send them as plain text, at most 120 characters for a title and 200 for a message, and the page never renders them as HTML.
- **Not here:** showing status anywhere on the page. The planned status brief does the sidebar, the tab's title and the icon.

## Files you OWN

- `server/src/domain/rex/sessions.ts`, `server/src/domain/rex/types.ts`, and a new `server/src/domain/status/` if the model wants its own folder
- `server/src/features/events/` (new) and the `seen` route beside the sessions routes
- `shared/src/events.ts` (new) and `shared/src/index.ts`
- `web/src/features/sessions/`
- The fake Rex in `server/src/testing/` (the three events and two methods)
- `corpus/wiki/session-status.md` (new), `corpus/wiki/rex-api.md` (the events and the OSC 7501 format), `corpus/wiki/architecture.md`, `corpus/wiki/status.md`, `corpus/log.md`, `corpus/index.md`

## Files you must NOT touch

- The viewer socket and its protocol, the mirror, the access code (use its gate, don't change it), the terminal feature
- Any Rex session not labelled `oriel-test-`

## Steps

1. On the real Rex, in an idle `oriel-test-` session: attach it from a second connection and check that nothing changes for the first (size, owner, focus). Then check whether `program_status` and `title` wake the idle terminal, and record what you find in `rex-api.md`.
2. Failing tests first, against the fake Rex: the most urgent state wins in a block and in a session; `done` stays `unseen` after a `program_status_removed`; `seen` clears it; a new report replaces it.
3. The model in the server, then the events socket, then the `seen` route.
4. The page: one hook feeds the session list from the socket, and `useOpenSession` calls `seen`. Remove the poll.
5. Against the real Rex (`npm run test:rex`): in an `oriel-test-` session, print `working`, `blocked` with `kind=permission`, then `done`, and check what the socket sends after each.

## Acceptance

- `grep -rn POLL_MS web/src` finds nothing.
- Tests cover the state order, the `unseen` rule (from `done`, from `idle` and from no record), `seen` on opening and on a finish while open and visible, every removal reason, the 4-a-second limit, a reconnect, and the socket refusing a request without the key.
- `npm run check` and `npm run test:rex` pass.
- `session-status.md` records the model, the messages and the limits.

## Owner steps

- `npm run service:update` when convenient.
