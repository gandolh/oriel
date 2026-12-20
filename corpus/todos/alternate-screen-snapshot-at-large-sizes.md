---
title: The alternate screen's snapshot at 1000x1000 blocks for over 200 ms
created: 2026-12-18
status: dropped
---

**Dropped on 2026-12-20, in the backlog grill.** With history full, the cost runs about 27 to 38 ms per million cells (history included): 11 ms at 80x24, 38 ms at 250x60, 229 ms at 1000x1000 ([the table](../wiki/streams-and-mirror.md)). A 1080p screen at a 12 px font is about 270x70, roughly 40 ms; a 4K screen is about 550x145, roughly 85 to 110 ms, between the 60 ms set for 250x60 and the 150 ms set for 1000x1000. Only sizes near the 1000x1000 cap (`VIEWER_MAX_SIZE`) pass 150 ms, and it is paid once per viewer join and per redraw while a full-screen program is up. Reopen if a measured pane passes 150 ms.

Found by [brief 25](../briefs/done/25-the-mirror-is-libghostty.md) (`corpus/verify/25-libghostty-mirror/cost.ts`,
table in [streams-and-mirror.md](../wiki/streams-and-mirror.md)). libghostty's formatter writes only the active screen,
so while a full-screen program is up the mirror makes the primary screen behind it from a copy: the terminal encoded,
decoded, `CSI ? 1049 l`, formatted. With 5,000 lines of history full at 1000x1000 (every cell written) that costs
229 ms a snapshot, the encode about 65 ms and the decode about 70 ms on top of the formatting; the brief's target was
150 ms. 80x24 (11 ms) and 250x60 (38 ms) are well under theirs. The event loop is blocked for all of it, once per
viewer join (shared by viewers joining together) and per redraw.

Options, none tried:

- Keep the formatted primary while the alternate screen stays up, dropped on a resize, on leaving the alternate screen
  and on a new epoch. Only the first join pays. The primary part would have to leave out terminal-wide extras (modes,
  scrolling region, tab stops), which a program can change meanwhile, and let the active part carry them; check that
  xterm.js still draws the primary right under default modes.
- Ask Ghostty for a formatter option that names the screen, so the primary can be written out without a copy.
- Don't use `CSI ? 47` tricks on the live terminal: entering the alternate screen copies the primary's cursor into it.
