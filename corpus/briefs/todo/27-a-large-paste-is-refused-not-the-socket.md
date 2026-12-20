# Task 27: A large paste is refused, and the socket stays open

**Depends on:** nothing.

**Builder:** Sonnet: one shared helper, one check before a paste, and the notice the terminal already has.

**Before you start:** run `brief-board guide`.

Filed 2026-12-20 from the todo [a-large-paste-closes-the-viewer-socket](../../todos/a-large-paste-closes-the-viewer-socket.md),
seen while reading the terminal code for [Task 22](../done/22-a-message-box-under-the-terminal.md).

## Context

`TerminalInput.paste()` in `web/src/features/terminal/input.ts` sends the clipboard's text as one `paste` message
with no size check. The server's schema (`viewerPasteSchema` in `shared/src/viewer.ts`) caps `text` at
`VIEWER_MAX_TEXT` (32 Ki UTF-16 units), and `ws` refuses a frame over `VIEWER_MAX_MESSAGE_BYTES` (64 KiB). JSON
escaping can push a text under 32 Ki past 64 KiB. Either way the socket closes (1008 or 1009) and the page doesn't
reconnect, so one large paste ends the terminal until a reload.

The message box already refuses such a text before sending: `refusal(text)` in `web/src/features/compose/limits.ts`
measures the UTF-8 text and the encoded JSON message, and `MessageBox.tsx` shows its answer as a note. Its words name
the box ("the box sends at most 32 KiB at once"). The terminal has a notice line of its own: `setNotice` in
`Terminal.tsx`, shown for 10 s (`NOTICE_MS`), used today for server errors and a refused copy.

## Decisions

All settled. None is open.

- **Refuse, don't split.** A paste over either limit is not sent, and the terminal's notice says why. Splitting it
  into several `paste` messages was rejected: each reaches Rex as its own paste, so a program that turned on
  bracketed paste (Claude Code) would get several pastes where the user made one.
- **One helper for both.** `refusal()` moves out of `web/src/features/compose/` to a place both features import (the terminal
  feature's `index.ts` or a module under `web/src/lib/`), with words that fit both: "Not sent: the text is 40.2 KiB,
  and Oriel sends at most 32 KiB at once." and the same change to the escaped-message sentence. The message box keeps
  showing it in its note.
- **The check runs before the claim.** A refused paste claims nothing and scrolls nothing.
- **The input reports through its target.** `InputTarget` gains a way to report a refused paste, and `Terminal.tsx`
  wires it to `setNotice`, as it does for a refused copy.
- **The limits stay as they are.** 32 KiB and 64 KiB are the server's guard; nothing here raises them.

## What to do

1. Move `refusal()` and its tests, change its words, and point `MessageBox.tsx` at the new place.
2. In `TerminalInput.paste()`: run it first; on a refusal, report it and return.
3. Tests in `input.test.ts`: a paste of 32 KiB of ASCII goes; one byte more is refused and sends nothing; a text
   under 32 KiB whose escaped message passes 64 KiB (for example 20,000 backslashes) is refused; a refusal doesn't
   claim the block.
4. In a browser on the test container (`npm run test:up`, then `test:down`), in an `oriel-test-` session: paste
   40 KiB of text into the terminal. The notice shows, the terminal still takes typing, and the server's log has no
   socket close. Then paste 1 KiB: it arrives. Close the session.
5. `npm run check` once at the end.

## Files you OWN

- `web/src/features/compose/limits.ts` (moved) and its test, `web/src/features/compose/MessageBox.tsx` (the import)
- `web/src/features/terminal/input.ts`, `input.test.ts`, `Terminal.tsx` (the wiring)
- `corpus/wiki/terminal.md` (the paste row says what a large paste does), `corpus/wiki/message-box.md` (where the
  helper lives now), `corpus/wiki/ui-sdk-trial.md` (one line: no ui-sdk part was involved), `corpus/wiki/status.md`,
  `corpus/log.md`

## Files you must NOT touch

- `shared/src/viewer.ts` and the server: the limits stay
- Any Rex session not labelled `oriel-test-`. Never restart Rex.

## Acceptance

- The new tests pass, and the message box's tests pass with the new words.
- Step 4's browser check: the notice shows, the socket stays open, the small paste arrives. No screenshot goes into
  git: a capture shows the real prompt.
- `npm run check` exits 0.
- `bash corpus/lint.sh` is clean.
- The outcome names the owner step: `npm run service:update` (the page changes).
