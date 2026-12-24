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
