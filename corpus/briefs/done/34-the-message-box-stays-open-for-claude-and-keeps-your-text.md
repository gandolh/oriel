# Task 34: The message box stays open for Claude and keeps your text

**Depends on:** none.

**Builder:** Sonnet: one new field from the status model to the box, and one guard on a click.

**Before you start:** run `brief-board guide`.

Filed 2026-12-23 by the third improvements sweep over the estate's repos. The code was read again before filing. Line
numbers are from that day.

## Context

The message box closes when it should stay open, and loses its text when it should keep it. It shuts while Claude Code
draws on the full screen, and a click on the session that is already open throws away a half-written message.

**The box shuts.** Task 22 decided that a program that reports its status keeps the box, whichever screen it draws on.
The status feed didn't exist yet, so `web/src/features/compose/MessageBox.tsx:32` got a `statusReported` prop to be
connected later. Task 20 built the feed on 2026-12-18, and nobody connected it: `web/src/App.tsx:85` never passes the
prop. With a block on the alternate screen whose program had reported `blocked` as `claude-code`, the page's feed said
so and the box was still disabled, with "The program on the full screen takes keys directly: type in the terminal."

**The text goes.** `App.tsx:57` gives `open` straight to the session list. A click on the open session's entry
attaches again, takes the terminal and the box off the page and puts new ones there. The text in the box was gone
after such a click. `App.tsx:31-38` already guards the avatars against this.

## Decisions

All settled. None is open.

- **Each session in the feed carries `reporting`: the ids of its terminals that hold a status record now.** The box
  asks about the block it writes to. The session's `app` isn't enough, because it can come from another pane: vim in
  the open pane would then keep the box.
- **`statusReported` is true when `reporting` holds the open block's id.**
- **A click on the open session, while its terminal is connected or connecting, attaches again in the background.**
  The same block: the terminal and the box stay, the label is updated and the terminal takes the focus, as it does
  today. Another block: the page moves to it, as today, since this click is how the owner follows a changed focus. A
  failed attach changes nothing on the page.
- **When the terminal has stopped for good, the click opens the session afresh, as today.**
- **Switching to another session still drops the text.** Task 22 decided that.
- A record can outlive its program, as a shell without prompt marks showed in task 20. The box then stays open in vim.
  Accept that.

## Files you OWN

- `shared/src/events.ts`, `server/src/domain/status/status-model.ts` and its test
- `web/src/App.tsx`, `web/src/App.test.tsx`, `web/src/features/sessions/useOpenSession.ts` and its test
- `web/src/features/compose/MessageBox.tsx` (the prop's comment only), `web/src/testing/events-socket.ts`
- Test data in other files that builds a whole session status: only the new field
- `corpus/wiki/message-box.md`, `corpus/wiki/session-status.md`

## Files you must NOT touch

- `web/src/features/terminal/`, `web/src/features/avatars/` outside test data, `server/src/features/` outside test
  data

## What to do

1. Add `reporting` to the schema and fill it in the status model. A record that comes or goes publishes the session
   even when its state stays the same.
2. Pass `statusReported` from `App.tsx`.
3. Add the quiet attach to `useOpenSession` and use it for the open session's entry.
4. Replace "until the feed reaches the page" in `corpus/wiki/message-box.md` with what is true now.

## Acceptance

- The status model lists a block after its first record and drops it when the last one is removed. A record in another
  pane doesn't list the open one.
- With the open block on the alternate screen, the box is enabled when `reporting` holds it and disabled when it
  doesn't.
- After a click on the open session with the same block, the terminal is the same element and the box keeps its text.
  With another block the page shows that one. With a refused attach nothing changes. With a stopped terminal the
  session opens afresh.
- `npm run check` exits 0. Deploy step: `npm run service:update`, the owner's.

## Outcome (2026-12-24)

- Each session in the events feed carries `reporting`, and `App` passes `statusReported` to the box from it. A click on the open session in the list, while its terminal is connected or connecting, attaches again in the background (`useOpenSession`'s `reattach`).
- Acceptance: each line is a test (the status model, `App.test.tsx` with a stand-in terminal and events socket, the hook). Each rule was broken once and a test failed. `npm run check` exit 0.
- A choice the brief left open: an attach that answers with no block changes nothing on the page, like a refused one.
- The avatar of the open session still does nothing, as before.
- Not done: no browser walk against a real Rex.
- Owner step: `npm run service:update`.
