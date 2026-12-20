---
title: The page draws an emoji one cell wide
created: 2026-12-18
status: promoted
---

**Promoted on 2026-12-20 to [brief 28](../briefs/todo/28-the-page-counts-an-emoji-two-cells-wide.md): `@xterm/addon-unicode11`.**

Seen in brief 25's browser check (2026-12-18): bash echoing `printf '... 😀\n'` drew the emoji over the `\` after it.
The page's xterm.js uses its default Unicode 6 widths, where most emoji are one cell; Rex's terminal (Ghostty) and
the server's mirror give them two. Any character whose width differs puts the rest of its row one cell off on the
page, and readline's redraws then land on the wrong cells. It isn't the mirror: the snapshot's rows match Rex's.

Next step: load `@xterm/addon-unicode11` (or the newer graphemes addon) in `web/src/features/terminal/` and activate
its version, then compare a row of emoji, CJK and combining marks with `rex capture` in Chromium.
