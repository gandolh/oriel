> Superseded on 2026-12-17: the owner chose libghostty for the mirror, which meets this brief's targets without cutting the history by cells; its `too_large` rule moved into [25](../todo/25-the-mirror-is-libghostty.md).

# Task 14: A large terminal doesn't stall the others

**Depends on:** [13](../done/13-session-reads-try-again-after-a-failure.md): the emulator class it adds is where this goes.

**Builder:** Opus.

**Before you start:** run `brief-board guide`.

## Context

When a browser opens a terminal, Oriel's server writes out that terminal's whole screen and history in one go, and every other terminal waits meanwhile. At a normal size nobody notices. On a very wide terminal it takes 0.4 s, and at the largest size Rex allows it would take 4 s and over 1 GB of memory. This brief bounds that work by how much there is to write.

## What is known (measured 2026-12-09, [the table](../../wiki/streams-and-mirror.md))

`snapshot()` with 5,000 lines of history: 39 ms at 80x24, 119 ms at 250x60, 393 ms at 1000x1000. The screen alone: 77 ms at 1000x1000, 3.9 s and 1.3 GiB at 5000x5000. The page asks for 1000x1000 at most, but another Rex client can size a block up to 5000x5000.

## Decisions

All settled. None is open.

- **The history in a snapshot is bounded by cells, not lines:** the whole screen, plus the newest history lines that fit in 500,000 cells. At 80 columns that is still all 5,000 lines; at 250 columns it is 2,000; at 1,000 columns, 500. The mirror itself keeps its 5,000.
- **The page says nothing about the cut.** Older lines are still in Rex, and the page has no way to ask for them today.
- **A block over 2,000,000 cells isn't written out.** The viewer gets `state: "opening"` with the reason `too_large` and the page says "This terminal is too large to show (5000 × 5000)." When the block shrinks, the snapshot follows by itself. Nothing disconnects.
- **No worker and no slicing.** With these bounds the longest pause is under about 130 ms, and both would add a second copy of the screen's state.

## Files you OWN

- `server/src/domain/mirror/**`, `server/src/features/viewers/viewer.ts` and `hub.ts`
- `shared/src/viewer.ts` (the reason), `web/src/features/terminal/` (the message)
- `corpus/verify/07-viewers/parse-cost.ts` (new rows), `corpus/todos/snapshot-cost-at-large-sizes.md`, `corpus/wiki/streams-and-mirror.md`, `corpus/wiki/viewers.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- The data stream, the access code
- Any Rex session that isn't labelled `oriel-test-`

## Acceptance

- Measured with `parse-cost.ts`, history full: at most 60 ms at 80x24 and 250x60, and at most 150 ms at 1000x1000.
- Tests: the history's line count at 80, 250 and 1,000 columns; a block over the limit gives the reason and no snapshot; shrinking it gives the snapshot.
- In the browser, against the fake Rex: the message shows, then the terminal.
- `npm run check` and `npm run test:rex` pass.

## Owner steps

- `npm run service:update` when convenient.
