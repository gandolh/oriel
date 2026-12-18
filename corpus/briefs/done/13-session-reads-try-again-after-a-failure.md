# Task 13: Session reads try again after a failure

**Depends on:** nothing. Rewritten on 2026-12-17: it was "The mirror has one way to fail", and its mirror half went to [25](../done/25-the-mirror-is-libghostty.md) when the owner chose libghostty for the mirror ([decisions.md](../../wiki/decisions.md)). Runs before 25 and [20](../todo/20-session-status-reaches-the-page.md), which change `sessions.ts` too.

**Builder:** Sonnet: one helper and three call sites, with tests.

**Before you start:** run `brief-board guide`.

## Context

Oriel's server reads each open session's state from Rex. When a read fails, the server tries again in one place only: the full read after the control connection resets. The other two reads log the failure and stop, so that session stays out of date until something else happens to it. This brief gives all three reads the same retry.

It comes from the simplify review of 2026-12-07, whose notes are in [the todo](../../todos/mirror-and-session-redesign-notes.md).

## What is there (read 2026-12-17)

- `server/src/domain/rex/sessions.ts`: the read after a reset, which retries; the refresh of one view (`scheduleRead`), which only logs; and the session-list read driven by an event (`logRefreshFailure("the session list", …)`), which only logs.
- `server/src/lib/backoff.ts` has `backoffDelayMs(attempt)`: 500 ms doubling to 10 s, with jitter. `client.ts` and `data-stream.ts` use it for their reconnect loops.

## Decisions

All settled. None is open.

- **One `retryWithBackoff(task, { signal })` in `server/src/lib/backoff.ts`**, built on `backoffDelayMs`, used by the reset read, the view refresh and the list read.
- **A disconnect ends every pending retry**, since the next reset reads everything again. A newer read of the same view or list replaces a pending one rather than running beside it.
- **`client.ts` and `data-stream.ts` keep their reconnect loops.** They already use `backoffDelayMs`, and a reconnect isn't a read.
- **Not here:** the mirror and both copies of `bounded-counts.ts` (brief 25).

## Files you OWN

- `server/src/domain/rex/sessions.ts`, `server/src/lib/backoff.ts` and their tests
- `corpus/todos/mirror-and-session-redesign-notes.md` (the retries' part), `corpus/wiki/rex-client.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- `server/src/domain/mirror/**`, the viewer protocol, the access code
- Any Rex session that isn't labelled `oriel-test-`

## Steps

1. Failing tests first, against the fake Rex in `server/src/testing/`: a failed view refresh is read again without another event; so is a failed list read; a disconnect cancels both.
2. The helper, then the three call sites.

## Acceptance

- The three tests above pass, and each fails with its call site's retry taken out (try it, then restore it).
- `npm run check` and `npm run test:rex` pass, with no test weakened.

## Owner steps

- `npm run service:update` when convenient.

## Outcome (2026-12-17)

- `retryWithBackoff(task, { signal, backoff?, retryable?, onFailure? })` in `server/src/lib/backoff.ts`: runs until success, waits `backoff(attempt)` between failures, returns `undefined` when the signal aborts (also during a wait), throws a failure `retryable` refuses.
- `SessionModel` keeps one abort controller for all pending retries; a client state other than `ready`, and every reset, aborts it and makes a new one. The view refresh's coalescer aborts its own wait when a newer event arrives; the list read aborts the previous list read's wait. `RexDisconnected` is not retried.
- Tests: three in `backoff.test.ts`; four in `sessions.test.ts` (failed view refresh read again, failed list read read again, a drop ends each pending retry). Each retry test fails with the retry taken out (`retryable` made false), and each cancel test fails with both abort calls taken out; both tried, then restored.
- `npm run check` and `npm run test:rex` pass (57 files, 501 tests; 57 and 494 before: seven tests more).
