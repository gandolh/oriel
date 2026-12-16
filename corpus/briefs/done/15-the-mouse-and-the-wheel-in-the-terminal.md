# Task 15: The mouse and the wheel in the terminal

**Depends on:** nothing. Independent of 13 and 14.

**Builder:** Opus: it starts by finding out what Rex accepts.

**Before you start:** run `brief-board guide`.

## Context

In Oriel's terminal, programs that use the mouse (an editor, `htop`) get no clicks, and the wheel does nothing in a full-screen program such as `less`. Brief 08 left the mouse out because Rex doesn't document what it expects. This brief finds that out in a test session, then sends clicks, drags and the wheel, and makes the wheel scroll full-screen programs as Windows Terminal does.

## What is known (checked 2026-12-12)

- `rex api describe block.event` lists `mouse` and `wheel` among the events a client may send, gives the payloads of `paste` and `focus` only, and says a payload of the wrong shape is refused with `bad_request`.
- In the page, xterm.js turns the mouse into reports when a program asks for them, and the wheel into arrow keys in a full-screen program. The page sends neither.
- **A trap in the fallback below:** the snapshot's serialiser restores which mouse events a program wants (modes 1000, 1002 and 1003) but not how it wants them written (1006). A page that joins later would write them the old way.

## Decisions

All settled. None is open.

- **Step 1 is a probe, at most two hours.** In an `oriel-test-` session running a program that prints what the mouse sends, call `block.event` with `mouse` and `wheel` payloads, and read the refusals until one is accepted and the program prints it. Also read what `rex events --all --json` and Rex's `/llms.txt` show. Write the shapes into `rex-api.md`.
- **If the shapes are found, the page sends events:** `mouse` and `wheel` messages in the viewer protocol, with bounds (the cell inside the screen, a known button, at most 60 moves a second), through the same queue as the keys. Rex writes them the way the program asked.
- **If not, the page sends xterm.js's own reports** through the existing `input` message, and the server adds mode 1006 to the snapshot when the program set it.
- **Who gets the mouse, as in Windows Terminal:** the program while it asks for the mouse; with Shift held, or when no program asks, the page selects text.
- **The wheel:** to the program while it asks for the mouse; three arrow keys a notch in a full-screen program that doesn't; the page's own history otherwise.
- **A click claims the block** as a key does, when it goes to the program. Scrolling and selecting never claim.
- **No touch gestures.** A phone isn't a target of this page.

## Files you OWN

- `shared/src/viewer.ts`, `server/src/features/viewers/**`, `web/src/features/terminal/**`, `server/src/testing/` (the fake Rex's answers)
- `corpus/todos/mouse-and-wheel.md`, `corpus/wiki/rex-api.md`, `corpus/wiki/terminal.md`, `corpus/wiki/viewers.md`, `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- The key mapping, the access code
- Any Rex session that isn't labelled `oriel-test-`. The probe never runs in the owner's sessions

## Acceptance

- `rex-api.md` has the payloads, or what was tried and refused.
- In Chromium against the real Rex, in a test session: a click and a drag reach a program with mouse reporting on, also after a reload; Shift and drag selects text; the wheel moves `less`, and scrolls the history at a shell prompt.
- Tests for the mapping (buttons, modifiers, cells at the edges), the move limit and the three wheel cases.
- `npm run check` and `npm run test:rex` pass, and no `oriel-test-` session is left.

## Owner steps

- `npm run service:update` when convenient.

## Outcome (2026-12-16)

The probe found the shapes in about ten minutes (14:57 to 15:06, the format check included), so the page sends events and the fallback (xterm.js's reports through
`input`, mode 1006 in the snapshot) was not needed. Neither `/llms.txt` nor `/api/help` gives the payloads and
`rex events --json` on the session shows no input; the field names came from the Go struct tags in Rex's binary, each
then tried in an `oriel-test-` session against a program printing what it reads ([rex-api.md](../../wiki/rex-api.md)).
Rex writes one report per wheel event whatever its delta, writes nothing for the wheel in a full-screen program without
mouse reporting, and accepts an unknown button or modifier silently, so the page counts notches, sends the arrows
itself, and the schema bounds every field.

- `shared/src/viewer.ts`: `mouse { action, button?, buttons, x, y, mods }` and `wheel { direction, x, y, mods }`
  (cells 0 to 999, three buttons, four modifiers). The server sends both as `block.event` through the typing queue;
  a waiting move is replaced by the newer, and a full queue drops a move without `busy`
  ([viewers.md](../../wiki/viewers.md)).
- `web/src/features/terminal/mouse.ts`: who gets the mouse and the wheel as the brief decided, a press settling who
  owns its drag, at most 60 moves a second and one per cell, a click to the program claiming as a key does, Ctrl+wheel
  left to the browser's zoom ([terminal.md](../../wiki/terminal.md)). The key mapping is untouched; the arrows are
  `key` messages built in `mouse.ts`.
- `live.rex.test.ts` gained a test that sends a click and a notch to `cat -v` and reads the SGR reports, and its
  cleanup now destroys the session before closing the app (it closed the Rex connection first, so a failing test
  left its session behind).
- `corpus/verify/15-mouse/browser-check.mjs`: 10 of 10 checks passed in Chromium against the real Rex on 7692: a
  click, a drag and a notch at their cells, again after a reload; Shift and drag copies `printf` with no report;
  one notch moves `less` from line 1 to 4 and back; the wheel scrolls the history at a prompt; no `oriel-test-`
  session left.
- `npm run check`: exit 0, 53 test files and 461 tests (Task 21 left 52 files, 438 tests: one file and 23 tests
  more). `npm run test:rex`: exit 0, 3 files, 10 tests.
