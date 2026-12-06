---
title: A data-stream test fails about once in 45 full runs
created: 2026-12-06
status: done
---

`server/src/domain/rex/data-stream.test.ts`, "starts over after a control reset that did not resume, once, when
the cancel arrives too", failed twice on 2026-12-06 out of about 45 runs of the whole suite (once in the
builder's run, once in eight controller reruns) and never in 55 runs of the test or its file alone. The failure
message was not captured. Two readings: the 3-second `waitFor` is too short when the suite runs in parallel, or a
control reset and a 1001 "data provider canceled" arriving together sometimes start over twice (the test expects
two tickets and two HELLOs), which would break "at most one fresh HELLO per trigger" (streams-and-mirror.md).
Next step: capture the message (run the suite in a loop until it fails and keep the output), then fix the cause.

## What was found (2026-12-06 and 2026-12-07)

The start-over test was never seen failing. Forty runs of `npx vitest run server` failed twice, each time in two
other tests at once (a client reconnect and the health route's ready state; a block-mirror check and Rex down
and back), all with `timed out waiting for ...` after only 27 to 49 ms of a 3-second `waitFor`. A sampler
comparing `Date.now()` with `performance.now()` for four minutes showed WSL's wall clock jumping 3.8 s forward,
then 1.1 s back, about every 33 s. `waitFor` set its deadline with `Date.now()`, so any wait that straddled a
forward jump timed out at once, in whichever tests were waiting then. That cause fits the rate seen (2 in 40
here, 2 in about 45 before) and the uncaptured failures, but it only explains a `timed out waiting for` message,
never a third ticket or HELLO.

Fixed: `waitFor` and the other test deadlines (`block-mirror.test.ts`, `live.rex.test.ts`) use the monotonic
`performance.now()`, and `server/src/testing/waitFor.test.ts` fakes the jump. After the fix, 40 runs of the
suite passed, and the start-over test passed 401 times in a row on its own with its counts (two tickets, two
HELLOs) holding each time. A double start-over was not observed, but these runs can't rule out a race rarer than
that; if the test fails again with a count of 3, reopen this.
