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
