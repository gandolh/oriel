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
