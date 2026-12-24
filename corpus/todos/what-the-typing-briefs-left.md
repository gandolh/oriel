---
title: What the typing briefs left
created: 2026-12-24
status: promoted
---

Promoted on 2026-12-24 to [task 36](../briefs/done/36-a-long-dictation-is-refused-like-a-paste.md), [task
37](../briefs/done/37-a-closed-page-gives-the-focus-back.md), [task
38](../briefs/blocked/38-a-session-without-a-block-says-so-on-a-click.md) (waits for its drawing) and [task
39](../briefs/todo/39-the-focus-check-is-tested-in-both-halves.md).

Seen by the builder of briefs 33 to 35. None of it was changed.

**1. Dictated text has no size limit.** A paste over 32 KiB is refused with a line
([brief 27](../briefs/done/27-a-large-paste-is-refused-not-the-socket.md)). Text that comes from a composition, the
emoji panel or dictation goes through `composed()` in `web/src/features/terminal/input.ts` with no such check, so a
very long dictation could close the socket for good, as the large paste once did.

**2. A reload doesn't say that the focus is gone.** The page sends no focus "out" when it is reloaded. Rex goes on
treating the terminal as focused, and the program gets no new report until the terminal loses the focus once. A walk
saw it: the report came only after a blur.

**3. An attach that answers with no block changes nothing on the page.** Brief 34 didn't say what should happen, and
the builder treated it like a refused attach (`web/src/features/sessions/useOpenSession.ts`). A person sees nothing.

**4. One half of a check has no test.** At a socket's first snapshot the focus is said when the focused element is a
textarea inside the pane (`sayFocusAtFirstSnapshot` in `web/src/features/terminal/typing.ts`). Taking away the
"is a textarea" half fails no test.

**Not tried by brief 33 to 35:** a real Windows clipboard and emoji panel; brief 35 in a browser (a Rex restart, a
secret changed under an open page); the test container, the image build and `npm run test:rex`.
