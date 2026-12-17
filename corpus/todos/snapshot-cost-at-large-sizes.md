---
title: A snapshot of a large block blocks the event loop
created: 2026-12-09
status: promoted
---

**Promoted on 2026-12-12 to [brief 14](../briefs/superseded/14-a-large-terminal-does-not-stall-the-others.md).**

Brief 07 measured the mirror (`corpus/verify/07-viewers/parse-cost.ts`, table in
[streams-and-mirror.md](../wiki/streams-and-mirror.md)). Every sequence stays under 100 ms at 1000x1000, but
`snapshot()` serialises the whole screen and the 5,000-line scrollback in one synchronous call inside a write
callback:

- 39 ms at 80x24 and 119 ms at 250x60 with the scrollback full;
- 393 ms at 1000x1000 with the scrollback full (6 million characters);
- 3.9 s and 1.3 GiB for the screen alone at 5000x5000, the largest size Rex's `resize` gives.

While it runs, every other block's output, every viewer and every request waits. A viewer joining, a redraw and a
slow viewer catching up each take one (shared by the viewers joining together). Viewers ask for at most
1000x1000, but another Rex client can size a block up to 5000x5000.

Options, none tried yet:

- Serialise a bounded scrollback for a joining viewer (`SerializeAddon.serialize({ scrollback })`), sized by
  cells rather than lines, and let the page ask for older lines when it scrolls back.
- Bound the mirror's scrollback by cells (columns times lines) instead of a flat 5,000 lines.
- Serialise in slices, yielding between them, or in a worker that holds the emulator.
- Refuse to mirror past some size and tell the viewer, as a cap on what one block may cost.

Also seen at 5000x5000: a seed blocks for 231 ms, a scroll of the whole screen 385 ms, a full screen of text
237 ms, ED 2 156 ms.
