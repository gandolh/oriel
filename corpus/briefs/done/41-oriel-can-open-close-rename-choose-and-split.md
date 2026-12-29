# Task 41: Oriel can open, close, rename, choose and split

**Depends on:** task 40.

**Builder:** Opus: eight calls into the owner's working multiplexer, each of which changes something for real.

**Before you start:** run `brief-board guide`, and read
[rex-app-layout-2026-12.md](../../wiki/rex-app-layout-2026-12.md), [rex-api.md](../../wiki/rex-api.md) and
[access.md](../../wiki/access.md).

Filed 2026-12-29. Line numbers are from that day.

## Context

Oriel can list sessions, make one, attach to one and type into its focused block
(`server/src/features/sessions/routes.ts`). It can't open a tab, close one, rename one, choose one, split a pane,
close a pane or choose a pane. The Rex app for Windows does all of that, and the owner wants Oriel to match it.

This task adds the calls to the server and nothing to the page. The buttons are drawn first and built by tasks 43
and 44.

## Decisions

All settled. None of them is open.

- **Eight routes, each one Rex call:** a new window in a session; close, rename and choose a window; split a block to
  the right or down; close a block; choose a block. Their names and shapes follow the routes that exist, and each has
  its access flag as [access.md](../../wiki/access.md) asks.
- **A new window and a new pane start a shell,** in the session's folder once task 42 gives a session one, and in
  Rex's own default until then. The route takes no path from the page.
- **The last window of a session can't be closed.** Rex would keep the session, empty. The route refuses with a code
  of its own. Closing a session is not part of this task.
- **A refusal from Rex reaches the page as a code,** never as Rex's own text.
- **Choosing a tab in Oriel must not switch a tab anywhere else.** The owner has another client open on the same
  sessions. Find out first whether a window chosen through one client is chosen for all of them: two clients on a
  scratch Rex server, one chooses, the other reads. Then:
  - if each client has its own, "choose a window" is Rex's call;
  - if it is shared, the route makes no Rex call. The page remembers its tab, and the viewer opens on that window's
    focused block by its id. Add what the viewer's route needs for that, and no more.

  The same rule and the same test hold for choosing a pane. Write what you found into
  [rex-api.md](../../wiki/rex-api.md).
- **Nothing here is undone by Oriel.** Rex's own undo of a close is out of scope.
- **Tests never touch a session they didn't make.** Sessions labelled `oriel-test-` on a scratch Rex server, closed at
  the end.

## Files you OWN

- `shared/src/sessions.ts` and what the new requests need beside it, with tests
- `server/src/features/sessions/`, `server/src/domain/rex/` (the calls), `server/src/features/viewers/routes.ts` only
  if a viewer must open by a block's id, all with tests
- `web/src/lib/api.ts`: the calls as functions, used by nobody yet
- `corpus/verify/41-tabs-and-panes-calls/`
- `corpus/wiki/rex-api.md`, `corpus/wiki/access.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- Every component of the page.
- The mirror, the message box, the avatars.

## What to do

1. Read each call in Rex's protocol document and write its name and its answer into
   [rex-api.md](../../wiki/rex-api.md) before using it.
2. Run the test of the shared choice, and write its result down.
3. Build the routes with their tests against the fake Rex: each call, each refusal, the last window.
4. A script in `corpus/verify/41-tabs-and-panes-calls/` goes through all eight on a scratch Rex server and reads the
   result back from task 40's feed.
5. Add the routes to [access.md](../../wiki/access.md), the log entry and the status line.

## Acceptance

- [ ] The script passes twice in a row and leaves no session behind.
- [ ] With two clients on one session, choosing a tab through Oriel leaves the other client's tab where it was.
- [ ] Closing the only window of a session is refused with its code.
- [ ] No pixel of the page differs.
- [ ] `npm run check` passes, but for the tests that need `::1` where the machine lacks it.

## Outcome (2026-12-29)

Built in the commit that ends in "(brief 41)". Nothing on the screen changed.

- **The choice is shared in Rex.** `session.focus_window` and `session.focus_block` from one client moved the tab and
  the pane of the other ([rex-api.md](../../wiki/rex-api.md#windows-and-splits-brief-41-2026-12-29)). So the two
  "choose" routes make no Rex call: they answer the block to view, from what the feed already knows. The viewer's route
  needed no change, since it opens on any block by its id.
- **A new tab or pane leaves the shown ones alone,** for every client: Rex switches to a new window unless it is told
  not to, and Oriel tells it.
- **The routes** and their answers are in [access.md](../../wiki/access.md#the-routes-for-tabs-and-panes). The Rex calls
  are in `server/src/domain/rex/layout-calls.ts`, the routes in `server/src/features/sessions/layout-routes.ts`, and the
  page's functions in `web/src/lib/api.ts`. An error the page gets now carries Oriel's code (`RefusedError`).
- **The last tab** is refused with `last_window` (409), by its own close and by its only pane's. Closes of one session
  run one after the other in Oriel. Another client can still close a tab between Oriel's look and its close: Rex has no
  "keep the last" for a window.
- **Closing the shown tab or the focused pane moves every client** to a neighbour. That is Rex's own rule, and no
  argument of the call turns it off.
- **Deviations.** The status page had reached its length limit, so its entries until 2026-12-18 are in
  [done-until-2026-12-18.md](../../wiki/done-until-2026-12-18.md). `server/src/lib/errors.ts` got the new code, and the
  fake Rex a file of its own for windows and splits.

Checks. All of them ran on a server started from the checkout and a scratch Rex server, none on the test container.
While building: the test of the shared choice, with two clients, and one run of the script (21 of 21). After the last
change to the code: everything named below.

- [x] The script passed twice in a row, 21 of 21 each time, and left no session behind.
- [x] With two clients on one session, a tab and a pane chosen through Oriel left the other client's where they were,
  and that client heard of no choice (the script).
- [x] Closing the only window is refused with `last_window` (the routes' tests and the script). With the turn-taking
  taken out, the test that closes both windows at once failed: both were closed.
- [x] No pixel of the page differs: no component and no stylesheet changed, and brief 23's browser check passed, 14 of
  14.
- [ ] `npm run check` was not run in full here. `check:fast`, `check:conventions`, the tests of the touched folders (176)
  and `npm run test:rex` (17) passed.

Owner step: none.
