# Task 13: The mirror has one way to fail

**Depends on:** [18](../done/18-spike-libghostty-vt-for-the-mirror.md), a spike whose verdict says whether this brief stands, needs rewriting or is superseded: read its outcome first. Runs before [14](14-a-large-terminal-does-not-stall-the-others.md), which changes the same file.

**Builder:** Opus: errors here stop the server or leave a wrong screen.

**Before you start:** run `brief-board guide`.

## Context

For each terminal, Oriel's server keeps a copy of the screen, the mirror, so a browser can join at any time. The copy is kept by xterm.js, and the code around it catches xterm's errors in seven separate places, with four ways to recover and at least one place missed. This brief puts xterm behind one class that reports every fault the same way, gives "too much output" one rule, and makes the other state reads try again after a failure.

It comes from the simplify review of 2026-12-07, whose notes are in [the todo](../../todos/mirror-and-session-redesign-notes.md).

## What is there (read 2026-12-12)

- `server/src/domain/mirror/block-mirror.ts`, 520 lines. In `seed()`, the loop that writes the held bytes into the fresh terminal calls `fresh.term.write(op.data)` outside any `try`, and `seed()` is started with `void`. If xterm refuses there, the promise rejects with nobody listening.
- Overflow has two forms: past 4 MiB while opening, the held bytes are thrown away; while live, xterm's own error at about 50 MB is caught. While a redraw is pending, every chunk is still handed to xterm, and each refusal builds an error.
- `server/src/domain/rex/sessions.ts` retries the read after a reset. The refresh of one view (`scheduleRead`) and the list read driven by an event only log a failure, so that session stays stale until something else happens to it.
- `bounded-counts.ts` exists twice, in the server and in `web/src/features/terminal/`. The two differ in the type they import and in the server's call when a repeat is refused.

## Decisions

All settled. None is open.

- **One class, `Emulator`, in `server/src/domain/mirror/emulator.ts`.** It alone calls xterm: write, resize, serialise, the count bounds, dispose. Each fault goes to one `onFault(what, error)`. The mirror has one answer: redraw from Rex at the next quiet moment.
- **One launcher for async work**, so no `void promise` in the mirror can reject unheard.
- **One overflow rule:** the emulator counts the bytes handed to xterm and not yet parsed, through write callbacks. Past 32 MiB it reports an overflow, before xterm's own limit. While a redraw is pending, `apply()` counts the bytes as dropped and returns.
- **The opening buffer keeps its 4 MiB** and reports through the same path.
- **One `retryWithBackoff` in `server/src/lib/backoff.ts`**, used by the reset read, the view refresh and the list read. A disconnect still ends it, since the next reset reads everything.
- **One `boundCounts` in `shared/`**, typed by the few members it uses, with an optional `onRefused`. Both copies go.
- **Not here:** viewers pausing for 0.2 to 0.3 s during a live redraw. Brief 07 answers a redraw with a fresh snapshot, so that is only an optimisation, and nobody has noticed it.

## Files you OWN

- `server/src/domain/mirror/**`, `server/src/domain/rex/sessions.ts`, `server/src/domain/rex/client.ts` and `data-stream.ts` (their retry loops only), `server/src/lib/backoff.ts`
- `shared/src/` (the bounds), `web/src/features/terminal/bounded-counts.ts` and its test, the import in `Terminal.tsx`
- `corpus/todos/mirror-and-session-redesign-notes.md`, `corpus/wiki/streams-and-mirror.md`, `corpus/wiki/rex-client.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- The viewer protocol, the access code, the page's look
- Any Rex session that isn't labelled `oriel-test-`

## Steps

1. A failing test first: xterm refusing a write during a redraw must not reject unheard. The fake Rex is in `server/src/testing/`.
2. The emulator and the launcher; then the overflow rule; then the retries; then the shared bounds. One commit each, every existing mirror test green after each.

## Acceptance

- `grep -rn "\.term\b" server/src/domain/mirror/block-mirror.ts` finds nothing, and `try` appears there only around calls to Rex.
- Tests: a fault in each emulator call ends in one redraw; an overflow while live and one while opening end the same way; a failed view refresh is read again without another event.
- `npm run check` and `npm run test:rex` pass, with no test weakened.
- The costs table in `streams-and-mirror.md`, measured again with `corpus/verify/07-viewers/parse-cost.ts`, is no slower by more than 10%.

## Owner steps

- `npm run service:update` when convenient.
