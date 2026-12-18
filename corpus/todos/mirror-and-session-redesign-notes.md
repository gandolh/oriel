---
title: Redesign notes for the mirror and the session model, from the 2026-12-07 simplify review
created: 2026-12-07
status: promoted
---

**Promoted on 2026-12-12 to [brief 13](../briefs/done/13-session-reads-try-again-after-a-failure.md).**

**The mirror's half, 2026-12-18:** [brief 25](../briefs/done/25-the-mirror-is-libghostty.md) replaced the xterm mirror
with libghostty, which settles the first two items: every libghostty call is synchronous and checked, and any fault
has one reaction (the stream starts over); there is no write queue to overflow (only the 4 MiB held while opening
remains). The third gets rare: a live re-seed now runs only after a picture, and viewers still wait for its read. The
last item stands for the page alone:
`web/src/features/terminal/bounded-counts.ts` is the only copy, and the server's went with xterm.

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
- **One retrying state reader.** Done on 2026-12-17 ([brief 13](../briefs/done/13-session-reads-try-again-after-a-failure.md)):
  `retryWithBackoff` in `server/src/lib/backoff.ts` serves the reset read, the view refresh and the list read.
  The client's and the data stream's reconnect loops keep their own loops on `backoffDelayMs`.
- **Bounded counts for the browser.** `bounded-counts.ts` is typed against `@xterm/headless`; the browser's
  xterm.js needs the same bound (see viewers-notes-from-the-review.md). A structurally typed module in
  `shared/` that both call, once `@xterm/xterm`'s `_core` hook is checked.
