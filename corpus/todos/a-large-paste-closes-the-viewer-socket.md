---
title: A large paste closes the viewer socket for good
created: 2026-12-16
status: promoted
---

**Promoted on 2026-12-20 to [brief 27](../briefs/done/27-a-large-paste-is-refused-not-the-socket.md): refused with the message box's helper, not split.**

Seen while reading the terminal code for [brief 22](../briefs/done/22-a-message-box-under-the-terminal.md) (not
checked in a browser yet).

`web/src/features/terminal/input.ts`, `paste()`, sends the clipboard's text as one `paste` message with no size check.
The server's schema (`shared/src/viewer.ts`, `viewerPasteSchema`) caps `text` at `VIEWER_MAX_TEXT` (32 Ki UTF-16
units), and a frame over `VIEWER_MAX_MESSAGE_BYTES` (64 KiB) is refused too; JSON escaping (backslashes, quotes,
newlines, control characters) can push a text under 32 Ki past 64 KiB. Either way the socket closes (1008 or 1009)
and the page doesn't reconnect, so one large paste ends the terminal until a reload.

## To decide

Refuse the paste in the page with a message (as brief 22's box does for its own text), or split it into several
`paste` messages. Either way, measure the encoded frame, not only the text's length. Brief 22's builder found the same
limit for the box; one helper could serve both.
