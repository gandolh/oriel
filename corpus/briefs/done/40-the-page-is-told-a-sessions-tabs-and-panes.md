# Task 40: The page is told a session's tabs and panes

**Depends on:** none.

**Builder:** Opus: the feed that every open page listens to gets more to carry.

**Before you start:** run `brief-board guide`, and read
[rex-app-layout-2026-12.md](../../wiki/rex-app-layout-2026-12.md) and
[session-status.md](../../wiki/session-status.md).

Filed 2026-12-29. Line numbers are from that day.

## Context

The owner wants Oriel's page to be like the Rex app for Windows: a session's windows as tabs, and panes side by side.
The page can't draw either today, because it is told one status per session and nothing else
(`shared/src/events.ts:32-59`). The server already holds every session's windows and layers
(`server/src/domain/rex/types.ts:98-114`) and follows their events (`server/src/domain/rex/sessions.ts:209-240`).

This task sends them to the page. Nothing on the screen changes: the tabs and the panes are drawn first and built by
later tasks.

## Decisions

All settled. None of them is open.

- **The feed carries, for each session, its windows in Rex's order.** For a window: its id, its label, the title of
  its focused block's terminal, and whether it is the session's active one. For a window's layout: the tree of its
  splits with their direction and ratio, each block's id, and which block is focused.
- **It arrives with the first message of the feed and again when it changes:** a window made, closed, renamed or
  chosen, a split made or closed, a pane resized, a title changed. Changes that come close together go out as one
  message, as the statuses do today.
- **A title is text from a program.** It is cut at 200 characters and has its control characters removed, in the
  server.
- **One schema in `shared/`,** checked on both ends as the feed's other messages are. A page that is older than the
  server ignores what it doesn't know, and a test holds that.
- **The page keeps it in the store it has for sessions** and draws nothing from it yet. The sidebar, the terminal, the
  message box and the avatars work as before.
- **Who may read it** is whoever may read the feed today. No new route.
- **Sessions are still capped as today.** A session with 50 windows sends 50; no page of results.

## Files you OWN

- `shared/src/events.ts` and its test
- `server/src/features/events/`, `server/src/domain/rex/sessions.ts` and their tests, only what the feed needs
- `web/src/features/sessions/useSessions.ts` and its test
- `corpus/wiki/session-status.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- Every component of the page: nothing a person sees changes.
- `server/src/features/viewers/`, `server/src/features/sessions/routes.ts`, the mirror.

## What to do

1. Write the schema and its tests first: a session with no window, with three, with a window split in three.
2. Fill it from what the server holds, and send it on connect and on each of the changes above. Test each change
   against the fake Rex the server's tests already use.
3. Take it into the page's store. Test that today's readers of the store see what they saw.
4. Check it on the test container against a real Rex, with sessions labelled `oriel-test-`: make two windows, split
   one, rename one, close one, and watch the feed with a small script in `corpus/verify/40-tabs-in-the-feed/`.
5. Add the feed's new part to [session-status.md](../../wiki/session-status.md), the log entry and the status line.

## Acceptance

- [ ] The script shows each of the changes in the feed within a second of making it in Rex.
- [ ] A page built before this task still works against the new server.
- [ ] No pixel of the page differs: the browser check of brief 23 passes as it did.
- [ ] `npm run check` passes, but for the tests that need `::1` where the machine lacks it.

## Outcome (2026-12-29)

Built in the commit that ends in "(brief 40)". Nothing on the screen changed.

- **The feed.** Each session in the `sessions` and `session` messages has `windows`: id, label, title, `active`,
  `focusedBlockId` and `layout`, a tree of blocks and splits. The fields are in
  [session-status.md](../../wiki/session-status.md#a-sessions-windows).
- **Where it is made.** `server/src/domain/status/session-windows.ts` reads Rex's view, the status model gives it the
  titles and says when a view or a title changed, and the hub sends status and windows as one message, at most four a
  second per session. A change told twice goes out once.
- **Found in Rex 1.0.1:** a window nobody named has a label all the same, `Window` and the last eight characters of its
  id. A tab that should show its terminal's title then has to know that form.
- **A race, found by the full suite on a busy machine:** the status model told of new windows for every title it read,
  also when the title had not changed, so an answer that came late was told as a change. It now tells only of a title
  that differs; the hub never sent the extra ones to a page.
- **Not in the feed:** floating layers and a zoomed block. The focused block is named even when it floats.
- **Deviations.** `sessions.ts` needed no change: it already follows every event named here. The titles live in the
  status model, so `status-model.ts` got `windows()` and `onWindowsChanged()`, and keeps a title at 200 characters;
  `focusedTitle` is still cut to 120. A control character becomes a space, as in every other title of the feed. The
  types of `events-connection.ts`, `app.ts` and the test helpers follow the new schema.

Acceptance:

- [x] The script shows each change within a second: ten changes, 245 to 320 ms each, the call to Rex included. It ran
  against a server started from the checkout and a scratch Rex server, not on the test container.
- [x] A page from before the windows: its schema, written out by hand in `shared/src/events.test.ts`, reads a session as
  it did. The schema of the commit before this one also read a live feed with no message refused and no field changed.
- [x] The browser check of brief 23 passed, 14 of 14. The page's change is in types only.
- [ ] `npm run check` was not run in full here. `check:fast`, `check:conventions`, the tests of the touched folders (171)
  and `npm run test:rex` (17) passed.

Owner step: none.
