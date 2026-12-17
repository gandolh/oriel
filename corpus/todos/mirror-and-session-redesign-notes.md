---
title: Redesign notes for the mirror and the session model, from the 2026-12-07 simplify review
created: 2026-12-07
status: promoted
---

**Promoted on 2026-12-12 to [brief 13](../briefs/todo/13-session-reads-try-again-after-a-failure.md).**

The 2026-12-07 `/simplify` review (altitude and efficiency angles) found these deeper shapes. Each changes
behaviour or reaches past the code it reviewed, so none was applied; weigh them when the viewers brief (07)
touches the mirror and the session model.

- **One fault boundary for the emulator.** `block-mirror.ts` guards xterm call by call (seven guards, four
  recoveries; a raw `fresh.term.write` inside a seed launched with `void` is unguarded). Make the emulator a
  class that alone calls write, resize, serialize and the CSI hooks and reports every throw through one
  `onFault`, plus one guarded launcher for async work; the one reaction is a redraw when quiet.
- **One overflow mechanism.** Live overflow is found by catching xterm's own 50 MB write limit; opening
  overflow has its own cap; they recover differently and add `redrawWhenQuiet` beside `armed`. A mirror-owned
  watermark counted through write callbacks, for both, with a "redraw" mode in the check, would replace both.
  Real backpressure needs a hook in `data-stream.ts`. Also: while a redraw is pending, `apply()` still hands
  every chunk to xterm (each refused write builds an Error); counting and returning early would be cheaper.
- **Viewers don't freeze during a live re-seed.** (2026-12-09: [brief 07](../briefs/done/07-viewers.md) answers a
  re-seed with a fresh snapshot to every viewer, so this stays an optimisation.) A live re-seed diverts output into `pending`, so viewers
  stall for the format read (209-281 ms under a flood in the spike). Keep calling `apply()` and copy each chunk
  into the fresh emulator's queue; a failure then just drops the queue.
- **One retrying state reader.** `SessionModel` retries only reads made after a reset; the list read and the
  view refresh driven by events still only log. A scheduler that marks a target dirty and re-reads it with
  backoff (the existing `refreshing` coalescer fits) would cover all three, with one `retryWithBackoff` in
  `server/src/lib/backoff.ts` shared by the client's, the data stream's and the session model's loops.
- **Bounded counts for the browser.** `bounded-counts.ts` is typed against `@xterm/headless`; the browser's
  xterm.js needs the same bound (see viewers-notes-from-the-review.md). A structurally typed module in
  `shared/` that both call, once `@xterm/xterm`'s `_core` hook is checked.
