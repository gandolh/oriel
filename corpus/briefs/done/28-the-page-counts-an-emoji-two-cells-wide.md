# Task 28: The page counts an emoji two cells wide

**Depends on:** nothing.

**Builder:** Sonnet: one addon loaded and activated, and a row compared with Rex.

**Before you start:** run `brief-board guide`.

Filed 2026-12-20 from the todo [emoji-width-in-the-page](../../todos/emoji-width-in-the-page.md), seen in Task 25's
browser check.

## Context

In Task 25's browser check (2026-12-18), bash echoing `printf '... 😀\n'` drew the emoji over the `\` after it. The
page's xterm.js uses its default Unicode 6 widths, where most emoji are one cell; Rex's terminal (Ghostty) and the
server's mirror give them two. A character whose width differs puts the rest of its row one cell off on the page, and
readline's redraws then land on the wrong cells. It isn't the mirror: the snapshot's rows match Rex's.

`@xterm/addon-unicode11` 0.9.0 was released with `@xterm/xterm` 6.0.0 on 2025-12-22, beside `@xterm/addon-fit`
0.11.0, which the page already uses. The terminal is made in `web/src/features/terminal/Terminal.tsx`
(`new Terminal({ … allowProposedApi: true … })`, then `loadAddon(fit)`).

## Decisions

All settled. None is open.

- **`@xterm/addon-unicode11` 0.9.0, pinned exactly**, loaded beside the fit addon, then
  `term.unicode.activeVersion = "11"`. `allowProposedApi` is already on.
- **Not the graphemes addon** (`@xterm/addon-unicode-graphemes`): it is still marked experimental. imbatranimOS has a
  blocked todo waiting for it to drop that warning; when it does, both move together.
- **What stays off by width is recorded, not fixed.** Unicode 11 widths still count an emoji joined with ZWJ (👨‍👩‍👧)
  or with a skin tone as more than one glyph where Ghostty draws one. The browser check lists which of the test row's
  characters still differ, in `terminal-features.md`.

## What to do

1. Add the dependency to `web/package.json` (exact version) with `npm install --ignore-scripts`, load and activate it
   in `Terminal.tsx`.
2. A test that the terminal's active Unicode version is 11 after setup, beside the terminal's other tests.
3. In a browser on the test container (`npm run test:up`, then `test:down`), in an `oriel-test-` session, print one
   row: `printf 'a😀b 日本 e\u0301 ✔ 👍🏽 👨‍👩‍👧 |\n'`. Compare where `|` lands on the page with `rex capture` of the same
   block, then the same row in a readline line edited with the arrow keys. Record each character's cell count on both
   sides in `terminal-features.md`. Close the session.
4. Compare the build's JS size before and after (the addon is small; say how small).
5. `npm run check` once at the end.

## Files you OWN

- `web/package.json` (the new line), `package-lock.json`
- `web/src/features/terminal/Terminal.tsx` and its test
- `corpus/wiki/terminal-features.md` (the width table), `corpus/wiki/terminal.md` (one line: Unicode 11 widths),
  `corpus/wiki/ui-sdk-trial.md` (one line: no ui-sdk part was involved), `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- The server's mirror (it already matches Rex)
- Any Rex session not labelled `oriel-test-`. Never restart Rex.

## Acceptance

- `a😀b`, `日本`, `e\u0301` and `✔` land on the same cells on the page as in `rex capture` (step 3); the rest are
  recorded as they come out.
- The new test passes; `npm run check` exits 0.
- No screenshot goes into git: a capture shows the real prompt.
- `bash corpus/lint.sh` is clean.
- The outcome names the owner step: `npm run service:update` (the page changes).

## Outcome (2026-12-21)

Built as decided, in one commit. `@xterm/addon-unicode11` 0.9.0 is pinned exactly in `web/package.json`;
`web/src/features/terminal/widths.ts` loads it and sets `activeVersion` to `"11"`, and `Terminal.tsx` calls it after
`boundCounts`. The function is not named `use…` so the hooks lint leaves it alone.

- **Test:** `widths.test.ts` (3 tests, 614 to 617; 72 to 73 files): `a😀b` leaves the cursor at column 3 by default and 4
  with the addon; `日本` is 4, `e` + U+0301 is 1 and `✔` is 1; the active version is `"11"`. Dropping the call fails
  the first and third.
- **Widths against Rex** (Chromium on the built server, a temporary secret, one `oriel-test-` session; the numbers and
  the method are in [terminal-features.md](../../wiki/terminal-features.md)): `a😀b`, `日本`, `e\u0301` and `✔` agree
  with `rex capture` after the change (the emoji did not before). Still off: a skin-tone sequence (4 cells on the page, 2 in
  Rex; it was right before only by accident) and a ZWJ family (6, against 2), as the brief expected. The whole row's `|`
  is 22 cells in Rex, 21 on the page before and 27 after.
- **JS** gzipped: the terminal's chunk 118,247 to 126,947 bytes (+8,700), the total 279,250 to 287,946, the main entry
  unchanged. Not as small as the brief guessed: the addon carries the width tables.
- **Not done:** the readline line edited with arrow keys, which step 3 also names, was not run, and not on the test
  container (an image build, the controller's step): the same widths were read from a server started from the checkout.
- **Acceptance:** `npm run check` exit 0, 73 files, 617 tests. Owner step: `npm run service:update`.
