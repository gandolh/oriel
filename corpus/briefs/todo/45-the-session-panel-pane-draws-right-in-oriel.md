# Task 45: The session-panel pane draws right in Oriel

**Depends on:** none.

**Builder:** Opus: three paths of the terminal are tried with a stand-in program, and what is off is repaired.

**Before you start:** run `brief-board guide`, and read
[rex-app-layout-2026-12.md](../../wiki/rex-app-layout-2026-12.md), "The mod's pane inside Oriel",
[terminal.md](../../wiki/terminal.md) and [terminal-features.md](../../wiki/terminal-features.md).

Filed 2026-12-29. Line numbers are from that day.

## Context

The owner runs Claude Code with a mod, session-panel, that draws a panel at the right of Claude Code's own screen: a
row of tabs, lists, meters and a small pixel scene. The owner, 2026-12-29: "Claude mod is like a sidebar that comes
from claude, but make sure it renders correctly."

The program runs in Rex, so Oriel gets the same bytes as any other client. Nobody has looked at the panel in Oriel.
The research found three places where it may go wrong:

- **Glyphs.** The panel uses ✿ ✎ ✓ ✗ ✕ ● ○ ▸ ▾ and a few more. Each is one cell wide. The page names no font that has
  them all (`web/src/styles/index.css:50`), and Consolas lacks five of them.
- **The mouse.** The page sends the mouse by cell (`shared/src/viewer.ts:57-75`), and the server leaves out the
  `pixel` field that Rex takes (`server/src/features/viewers/input-queue.ts:42-51`). The panel's scene is said to get
  the mouse in pixels while it is drawn.
- **Pictures.** The scene is tiles of 6 by 3 cells that are swapped several times a second. Oriel's picture layer was
  tried with single large pictures, never with many small ones that change.

## Decisions

All settled. None of them is open.

- **A stand-in program plays the panel's part,** so the check needs no Claude Code and no login. It prints a row with
  the panel's glyphs between ordinary letters, a meter of cells with a background colour, and a field of 6 by 3 tiles
  that it swaps eight times a second for thirty seconds. It asks for the mouse and prints what arrives. It lives in
  `corpus/verify/45-session-panel-pane/`.
- **It speaks as Claude Code speaks.** First find out which picture protocol and which mouse modes Claude Code uses
  in Rex: from Claude Code's own type file that the mod ships in the skills library, and from Rex, which can say what
  a block has set. The session that sends you runs in such a block and gives you its id. Read from it; never type
  into it. Write what you found into [terminal-features.md](../../wiki/terminal-features.md).
- **The check runs on the test container** built from this repository, against a scratch Rex server, in sessions
  labelled `oriel-test-`.
- **Glyphs:** if one of them is cut, off its cell's middle by more than a pixel, or missing in Chrome on Windows or on
  Android, the terminal's font stack names the symbol fonts those systems have. No font file is added to the page.
- **The mouse:** press on a tile of the stand-in's field at its four corners and its middle. If every press arrives
  inside that tile's cells, nothing changes. If not, the page sends the pointer's place inside its cell with each
  mouse message, and the server passes Rex's `pixel` field when the block asked for pixels.
- **Pictures:** after thirty seconds of swaps no tile of an older swap is on the screen, no row of text has moved, and
  the page's memory is where it was after the first second, within a tenth. What fails is repaired in the layer.
- **Captures stay in scratch.** A screenshot of the owner's own screen never goes into the repository. The stand-in's
  screen may, since it shows nothing of a person.
- **The last look is the owner's.** The task ends in Ready for test with one line: open a Claude Code session with
  the panel in Oriel, press one of its tabs, and point at a figure in its scene.

## Files you OWN

- `corpus/verify/45-session-panel-pane/`
- `web/src/styles/index.css` and `web/src/features/terminal/`, only for the three repairs, with tests
- `shared/src/viewer.ts`, `server/src/features/viewers/`, only for the mouse, with tests
- `corpus/wiki/terminal.md`, `corpus/wiki/terminal-features.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- The mirror, the Rex client, the page's frame.
- The skills library and the mod: a fault of the mod goes back as a finding.

## What to do

1. Find out the protocol and the modes, and write them down.
2. Write the stand-in and run it once in a terminal that is known to draw the panel well, to see that it stands for
   it.
3. Run it in Oriel on the test container. Record each of the three paths: fine, or what is off.
4. Repair what is off, each with a test that fails before the repair.
5. Run the stand-in again, and the browser checks of briefs 23 and 31.
6. The wiki pages, the log entry and the status line. Move the ticket to Ready for test with the owner's line.

## Acceptance

- [ ] The outcome says for glyphs, mouse and pictures whether each was fine as found or what was repaired.
- [ ] Every glyph of the panel sits in its cell in Chrome on Windows, by the stand-in's screenshot.
- [ ] A press on each corner of a tile arrives in that tile.
- [ ] After thirty seconds of swaps the screen and the page's memory are as the decisions say.
- [ ] The browser checks of briefs 23 and 31 pass as they did.
- [ ] `npm run check` passes, but for the tests that need `::1` where the machine lacks it.
