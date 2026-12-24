# Task 39: The focus check is tested in both halves

**Depends on:** none.

**Builder:** Sonnet: one test.

**Before you start:** run `brief-board guide`.

Filed 2026-12-24 from this repo's open todos, which the owner had read and asked to be built: stored data stays as it
is, and nothing a person sees changes without an approved drawing. The code was read again before filing. Line numbers
are from that day.

## Context

One half of a check can be taken out and no test fails. When a terminal connects, the page says that it has the focus
only if the
focused element is the terminal's own text field inside the pane, and nothing tests the "text field" half.

`sayFocusAtFirstSnapshot` (`web/src/features/terminal/typing.ts:75-88`) asks for a textarea and for an element inside
the pane. The test
"says nothing when something else on the page has the focus" (`web/src/features/terminal/typing.test.ts:234`) focuses
a textarea outside
the pane, which holds only the second half. Seen by the builder of brief 33.

## Decisions

All settled. None is open.

- **The half stays.** The listeners say `in` and `out` for the textarea alone (`fromTerminal` in the same file), so an
  `in` for another
  element of the pane would never get its `out`.
- **One more test beside the one that is there:** a button inside the pane has the focus, and the first snapshot says
  nothing.
- No code changes.

## Files you OWN

- `web/src/features/terminal/typing.test.ts`

## Files you must NOT touch

- `web/src/features/terminal/typing.ts`

## What to do

1. Write the test. Take the textarea half out by hand and see the new test fail, then put it back.
2. Take the pane half out and see the old test fail, then put it back.

## Acceptance

- The outcome note names the test that fails for each half.
- `git diff` shows no change outside the test file.
- `npm run check` exits 0.

## Outcome (2026-12-25)

- One test more in `typing.test.ts`: a button inside the pane has the focus, and the first snapshot says nothing.
- Each half was taken out once, in a copy of the checkout:
  - Without "is a textarea", "says nothing when another element inside the pane has the focus" fails, and no other.
  - Without "is inside the pane", "says nothing when something else on the page has the focus" fails, and no other.
- No code changed. `npm run check` exit 0.
- Owner step: none.
