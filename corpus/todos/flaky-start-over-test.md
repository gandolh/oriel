---
title: A data-stream test fails about once in 45 full runs
created: 2026-12-06
status: open
---

`server/src/domain/rex/data-stream.test.ts`, "starts over after a control reset that did not resume, once, when
the cancel arrives too", failed twice on 2026-12-06 out of about 45 runs of the whole suite (once in the
builder's run, once in eight controller reruns) and never in 55 runs of the test or its file alone. The failure
message was not captured. Two readings: the 3-second `waitFor` is too short when the suite runs in parallel, or a
control reset and a 1001 "data provider canceled" arriving together sometimes start over twice (the test expects
two tickets and two HELLOs), which would break "at most one fresh HELLO per trigger" (streams-and-mirror.md).
Next step: capture the message (run the suite in a loop until it fails and keep the output), then fix the cause.
