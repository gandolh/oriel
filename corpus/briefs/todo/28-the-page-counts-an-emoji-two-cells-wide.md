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
