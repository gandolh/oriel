# Task 38: A session without a block says so on a click

**Drawing:** design/38-a-session-without-a-block-says-so-on-a-click/, approved 2026-12-25. Where a number here and the
drawing differ, the drawing wins.

**Depends on:** none.

**Builder:** Sonnet: one more answer of the quiet attach, after the drawing.

**Before you start:** run `brief-board guide`.

Filed 2026-12-24 from this repo's open todos, which the owner had read and asked to be built: stored data stays as it
is, and nothing a person sees changes without an approved drawing. The code was read again before filing. Line numbers
are from that day.

## Context

A click on the session that is open can do nothing, without a word. It asks the session again which block is in front,
and when the
answer is "none" the page stays as it is, so the person can't tell whether the click was heard.

`reattach` (`web/src/features/sessions/useOpenSession.ts:84-100`) returns early for `blockId === null`. The builder of
brief 34 chose
that, because the brief didn't say. Opening a session afresh already says "This session has no block to show." for the
same answer
(`NO_BLOCK`, `web/src/features/sessions/useOpenSession.ts:17`). Read in the code, not seen.

## To draw first

The page with an open terminal, 1280 px wide, light and dark, right after the click: the line over the terminal, where
a refused copy or
paste is said today, shows "This session has no block to show." beside the label, and goes after ten seconds. The
terminal and the text
in the message box stay as they are. The drawing uses an invented prompt, not a capture of a real one.

## Decisions

All settled. None is open.

- **The terminal stays.** Its connection is still good, and dropping it would lose the text in the message box, which
  brief 34 set out to
  keep.
- **The sentence is the one that is there,** shown with the terminal's own notice line for its ten seconds.
- **A refused attach still says nothing.** Brief 34 decided that.
- **The terminal's link gets one more thing it can do,** say a line. The page has no other way to reach that notice.

## Files you OWN

- `web/src/features/sessions/useOpenSession.ts`, `web/src/features/sessions/useOpenSession.test.tsx`
- `web/src/App.tsx`, `web/src/App.test.tsx`, `web/src/features/terminal/Terminal.tsx`
- `corpus/wiki/terminal.md`, and a design folder for this brief's drawing

## Files you must NOT touch

- `server/`, `shared/`, `web/src/features/compose/`
- Any session that isn't labelled `oriel-test-`

## What to do

1. Failing tests: the hook tells its caller about an answer without a block, and the page shows the sentence and keeps
   the terminal and
   the box.
2. The change, then a look in a browser with a stand-in answer.

## Acceptance

- The built page or window is captured beside the pictures in
  `design/38-a-session-without-a-block-says-so-on-a-click/`, and the outcome names every difference.
- After such a click the terminal is the same element, the box keeps its text, and the sentence shows and goes again.
- The builder's own capture, with an invented prompt, looks like the drawing. It isn't committed.
- The tests already in the two test files pass unchanged.
- `npm run check` exits 0.

## Outcome (2026-12-25)

- `reattach` takes a third, optional function and gives it the sentence when the answer has no block. The page passes it to the terminal's link, which has one new call, `say(line)`: it shows a line on the notice line for ten seconds. A refused attach still says nothing, and so does an answer that comes after another session was opened.
- A line said again gets its ten seconds again, so a second click isn't answered by the line going away. This holds for every line there: a refused paste, a refused copy and an error from Oriel too. Before, the ten seconds ran from the first one.
- `web/src/features/terminal/index.ts` gained the type `TerminalLink`, which the page needs to call `say`. `corpus/wiki/message-box.md` names the new call.
- Tests: three in the hook's file and two in the page's, which run xterm.js itself in jsdom. Three of the five failed before the change; the other two hold what must stay quiet. Eleven breaks, one a rule or more, each failed a test. The tests that were there pass unchanged.
- The built page was looked at in headless Chromium, light and dark, with stand-in answers and an invented prompt: one viewer socket throughout, the same terminal, the same text in the box, the line there after 8 s and gone after 10. The three older lines still show.
- Set beside `proposed.webp` and `dark-proposed.webp`, two differences:
  - The cursor is an outline, since the click leaves the focus on the session in the list, as it did before. The drawing has a solid one. With the focus in the terminal the two are the same.
  - The avatars stand elsewhere, since they walk.
- `npm run check` exit 0.
- Not done: a walk against the real Rex (the answer without a block was a stand-in); `npm run test:rex`.
- Owner step: `npm run service:update`.
