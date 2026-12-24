# Task 36: A long dictation is refused like a paste

**Depends on:** none.

**Builder:** Sonnet: one check that is there already, in one more place.

**Before you start:** run `brief-board guide`.

Filed 2026-12-24 from this repo's open todos, which the owner had read and asked to be built: stored data stays as it
is, and nothing a person sees changes without an approved drawing. The code was read again before filing. Line numbers
are from that day.

## Context

A very long dictation can end the terminal until a reload. A paste over 32 KiB is refused with a line that says why,
but text that
comes from dictation, the emoji panel or an input method is sent without that check, and the server closes the
connection for good.

`composed()` (`web/src/features/terminal/input.ts:107-111`) sends whatever it gets as one `input` message. The server
takes at most 32
Ki characters in one (`viewerInputSchema`, `shared/src/viewer.ts:37`) and closes the socket on a longer one, and the
page doesn't
reconnect after that. `paste()` in the same file asks `refusal(text)` first. Read in the code by the builder of brief
33, not seen.

## Decisions

All settled. None is open.

- **`composed()` asks `refusal()` before it claims anything,** as `paste()` does, and reports through the same
  `refused`. A refused
  text sends nothing and claims nothing.
- **Refused, not split:** decided for pastes in brief 27, and the same holds here.
- **The sentence is the one the paste shows today** ("Not sent: the text is ...", `web/src/lib/limits.ts:18`), in the
  terminal's notice
  line, where the person now gets a closed terminal. No new wording.
- **The check's measure fits both messages:** an `input` and a `paste` of the same text take the same number of bytes
  on the wire.
- **The limits stay as they are.**

## Files you OWN

- `web/src/features/terminal/input.ts`, `web/src/features/terminal/input.test.ts`
- `corpus/wiki/terminal.md` (the row on composed text)

## Files you must NOT touch

- `web/src/lib/limits.ts`, `web/src/features/terminal/typing.ts`, `shared/`, `server/`
- Any session that isn't labelled `oriel-test-`. Never restart Rex.

## What to do

1. The two tests that the paste has, for `composed()`: exactly 32 KiB goes, one byte more is refused with nothing sent
   or claimed.
2. The check.
3. In Chromium, against a server started from the checkout with a temporary secret file, in an `oriel-test-` session:
   insert 40 KiB
   through the browser's input method calls, then type. Close the session.

## Acceptance

- In step 3 the sentence shows, the page's socket stays open, and the typing after it arrives.
- An emoji and a short composition still go, each once.
- The tests already in `web/src/features/terminal/input.test.ts` and `web/src/features/terminal/typing.test.ts` pass
  unchanged. No
  screenshot is committed.
- `npm run check` exits 0.

## Outcome (2026-12-24)

- `composed()` asks `refusal()` before it claims anything and reports through `refused`, as `paste()` does. Text over 32 KiB, or whose message passes 64 KiB once escaped, is not sent, and the notice line gives the paste's sentence.
- Tests: exactly 32 KiB goes; one byte more is refused with nothing sent or claimed. The second failed without the check. A claim put before the check fails it too, and a limit one byte lower fails the first.
- Walked in headless Chromium against the real Rex, on a server built from a copy of the checkout, with a temporary secret, in an `oriel-test-` session, closed afterwards. 40 KiB through `Input.insertText`, and 40 KiB as the end of a composition, each showed the sentence and sent nothing. The socket stayed open, the typing after it arrived, and an emoji and a two-character composition arrived once each. With the code from before, the same walk sent the 40 KiB and the socket closed.
- `npm run check` exit 0. The tests that were there pass unchanged.
- Not done: no real Windows dictation. A composition that holds 40 KiB before it ends hung headless Chromium, so the walk composed one letter and ended it with 40 KiB.
- Owner step: `npm run service:update`.
