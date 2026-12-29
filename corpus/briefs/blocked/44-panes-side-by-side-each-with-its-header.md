# Task 44: Panes side by side, each with its header

**Blocked by:** the owner's yes to its drawing on the design board

**Depends on:** tasks 40, 41 and 43.

**Builder:** Opus: several live terminals on one page, each with a mirror behind it.

**Before you start:** run `brief-board guide`, and read
[rex-app-layout-2026-12.md](../../wiki/rex-app-layout-2026-12.md), [viewers.md](../../wiki/viewers.md) and
[streams-and-mirror.md](../../wiki/streams-and-mirror.md).

Filed 2026-12-29.

## Context

In the Rex app a tab can hold several panes, and each pane has a header with its title and buttons to split it to
the right, split it down and close it. Oriel shows one terminal for a session: the focused block of the active window
(`web/src/features/sessions/useOpenSession.ts:31`). A tab that is split in Rex shows as one of its panes, and the
others can't be reached.

## To draw

One tab at 1280 in light, split in two side by side, and the same tab split in three (one pane on the left, two on
the right, one above the other). At 390 in dark, the same tab of three.

- **A pane's header:** its terminal's title, then split right, split down and ✕. The focused pane's header and border
  stand out by more than colour alone.
- **The line between two panes** can be dragged, and the picture shows it under the pointer.
- **The message box and the avatars' strip** stay under the whole tab. The box sends to the focused pane, and it says
  which.
- **At 390** one pane fills the width, with a control in its header that names it, "2 of 3", and goes to the next.

The Rex app's header has two more buttons, dim in the owner's picture. Nobody here knows what they do, so they are
left out, and the note beside the drawing says so.

## Decisions

Settled, whatever the drawing changes in the look:

- **The layout is Rex's.** Oriel draws the tree of splits that task 40 sends, with Rex's ratios, and changes it only
  through task 41's calls. A split made in another client shows up here.
- **One viewer for each pane on the screen.** Before anything is drawn, measure what a second and a third viewer cost
  in the server's memory and in the page's frame time, with the programs of the browser check running in each. Write
  the numbers into the outcome. If three panes can't keep the frame budget of [terminal.md](../../wiki/terminal.md),
  stop and say so.
- **A pane that is too small for its program** shows the program's own redraw at that size, as Rex does. Oriel sets
  each pane's size from its box.
- **Dragging a line** resizes in Rex when the pointer is let go, not on the way.
- **Choosing a pane never changes what another client shows** (task 41 found out how).
- **Keys behind Ctrl+B:** `%` split right, `"` split down, the arrows to the pane on that side, `z` to give one pane
  the whole tab and back.
- **Every new control has its line in the agent's policy.**

Open until the drawing has its yes: the look, and with it the files, the steps and the acceptance.

## Files you OWN

To be listed after the yes. Either way: `web/src/features/terminal/`, a new feature folder for the panes,
`web/src/features/sessions/useOpenSession.ts`, `web/src/agent/policy.ts`, their tests, `corpus/wiki/terminal.md`,
`corpus/wiki/viewers.md`, `corpus/wiki/status.md`, `corpus/log.md`.

## Files you must NOT touch

- The mirror and the Rex client, but for a fault found here, which goes back as a finding.

## Acceptance

To be written after the yes. It will hold at least:

- [ ] The builder's screenshots stand beside the drawing.
- [ ] A tab split in three in Rex shows three live panes, and typing reaches the one that has the focus.
- [ ] The measured cost of two and three viewers is in the outcome.
- [ ] `npm run check` passes, but for the tests that need `::1` where the machine lacks it.
