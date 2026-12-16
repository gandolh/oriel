---
title: The mouse and the wheel in the page's terminal
created: 2026-12-09
status: promoted
---

**Promoted on 2026-12-12 to [brief 15](../briefs/done/15-the-mouse-and-the-wheel-in-the-terminal.md), built on 2026-12-16.**

Brief 08 left the mouse out. Rex's `block.event` takes `mouse` and `wheel` events, but neither Rex's document
(`/llms.txt`) nor `/api/help` describes their payloads, so the page sends none: a program that turns on mouse
reporting (an editor, `htop`, `tmux` inside Rex) gets no clicks. The wheel scrolls xterm.js's own scrollback
in the normal screen; in a full-screen program, or with mouse reporting on, xterm.js turns it into arrow keys or
mouse reports, which the page never sends, so it does nothing there.

To do once the payloads are known (ask Rex's maintainers, or read what Rex for Mac sends with `rex events`):

- Send clicks, drags and the wheel as `block.event` while the program has mouse reporting on, and leave
  selection to xterm.js otherwise (Shift held selects, as in Windows Terminal).
- Add `mouse` and `wheel` to the viewer protocol (`shared/src/viewer.ts`) with bounds, and to the input queue.
- Decide what the wheel does in the alternate screen without mouse reporting.
