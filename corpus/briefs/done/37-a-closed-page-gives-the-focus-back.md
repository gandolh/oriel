# Task 37: A closed page gives the focus back

**Depends on:** none.

**Builder:** Opus: the last message of a queue that is about to stop, and several pages on one terminal.

**Before you start:** run `brief-board guide`.

Filed 2026-12-24 from this repo's open todos, which the owner had read and asked to be built: stored data stays as it
is, and nothing a person sees changes without an approved drawing. The code was read again before filing. Line numbers
are from that day.

## Context

After a reload the program in the terminal isn't told that the terminal has the focus again. The page never said that
it was gone, so
Rex still counts the terminal as focused and passes nothing on. The program hears of it only after the terminal loses
the focus once.

The page says `focus` `in` and `out` from its own listeners (`web/src/features/terminal/typing.ts`), and a page that
is reloaded,
closed or killed has no time to say `out`. On the server, `connect` (`server/src/features/viewers/hubs.ts:67-96`)
handles the closed
socket by taking the viewer out, and no focus is said. A walk of brief 33 saw it: the report came only after a blur.

## Decisions

All settled. None is open.

- **The server says it, not the page.** A message sent while a page unloads may never leave, and a browser that is
  killed sends none.
  The server always sees the socket close.
- **Each viewer remembers the last focus it said.** When a viewer that said `in` closes, and no other viewer of that
  block has said
  `in`, Oriel sends Rex one `focus` `out`. With another focused page on the same terminal it sends none.
- **It goes out although the queue stops with the last viewer.** `BlockHub.end` stops the input queue and drops what
  waits
  (`server/src/features/viewers/input-queue.ts:105-109`). Typed text that waits is dropped as today; the `out` is the
one message that
  still goes, after the call that is under way.
- **After a reload the order is `out`, then `in`:** the new page says `in` at its first snapshot, as today. If the old
  socket's close is
  seen only after the new page's `in`, the rule about other viewers sends no `out`.
- **When the block closed or Oriel shuts down, nothing is said,** as today.
- **A Rex that refuses the `out` gets a line in the log and nothing else:** there is no page left to tell.

## Files you OWN

- `server/src/features/viewers/hubs.ts`, `server/src/features/viewers/hub.ts`,
  `server/src/features/viewers/viewer.ts`,
  `server/src/features/viewers/input-queue.ts`, `server/src/features/viewers/hubs.test.ts`
- `corpus/wiki/viewers.md`, `corpus/wiki/terminal.md` ("Focus, sizes and leaving")

## Files you must NOT touch

- `web/`, `shared/`, `server/src/domain/`
- Any session that isn't labelled `oriel-test-`. Never restart Rex.

## What to do

1. Failing tests with the stand-in Rex of `server/src/features/viewers/hubs.test.ts`: the only viewer says `in` and
   closes; two
   viewers and the focused one closes;
   two focused viewers and one closes; a viewer that never said `in` closes; a viewer closes while a call to Rex is
under way and text
   waits.
2. The change.
3. In Chromium, on a server started from the checkout with a temporary secret file, in an `oriel-test-` session: run a
   small program that
   asks for focus reports and prints them. Reload the page, then close the tab. Close the session.

## Acceptance

- In step 3 the program prints one "out" and one "in" for the reload, and one "out" for the closed tab. The outcome
  note has its output.
- Text that waited when the last page closed isn't sent, as today.
- The tests already in `server/src/features/viewers/hubs.test.ts` pass unchanged. No screenshot is committed.
- `npm run check` exits 0.

## Outcome (2026-12-25)

- Each viewer keeps the last focus it said that the queue took. When one that said `in` closes and no other has the focus, Rex gets one `out`. The last viewer's goes after the call under way, and the text that waits is dropped, as before.
- The brief left three cases open, and they were settled its way:
  - An `out` the page said itself and that still waits when the last page closes goes too. Dropped, Rex would have kept the focus.
  - A new page on the same block waits for the old queue's last calls (each has 30 s at most), so its `in` can't overtake the `out`.
  - When only the stream failed (4001) the `out` goes, since the block lives on. The page says `in` again when it reconnects.
- A Rex that refuses the `out` leaves one warning in the log.
- Tests: 12 in `hubs.test.ts`, with the calls to Rex held back by hand. Nine failed before the change. The other three hold what must stay quiet, and each fails when its rule is broken. Fourteen breaks, one a rule, each failed a test. The tests that were there pass unchanged.
- Walked in headless Chromium against the real Rex, on a server built from a copy of the checkout, with a temporary secret, in an `oriel-test-` session, closed afterwards. A small program asked for focus reports and printed them:

  | Step | The program printed | With the code from before |
  | --- | --- | --- |
  | The page reloaded, the terminal not open yet | `out` | nothing |
  | The terminal open again | `in` | nothing |
  | A second tab on the same terminal | nothing | nothing |
  | The first tab closed | nothing | nothing |
  | The second tab closed | `out` | nothing |

- `npm run check` exit 0.
- Not done: a killed browser, and `npm run test:rex`.
- Owner step: `npm run service:update`.
