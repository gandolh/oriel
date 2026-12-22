---
summary: Questions still open for Oriel, as of 2026-12-22. None blocks a brief; the sign-in (a token link, then a cookie) and the browser terminal (xterm.js) were settled on 2026-12-06 and are in decisions.md. Left to check - on the owner's machine, from brief 08 - which Ctrl keys reach the page's terminal in a Chrome or Edge tab, and paste and copy with a real clipboard (Firefox was answered on 2026-12-12: it opens oriel.localhost and runs the terminal); and, in the brief that needs it, whether an installed web app shares the browser's cookie. What Rex's programs print that xterm.js lacks was answered by brief 19 on 2026-12-17 (terminal-features.md). Brief 29's two calls on pictures were answered on 2026-12-22 and brief 30 built the server's half; one question came out of it - Rex turns a picture sent as a path into plain picture data before Oriel sees it, so "ask before showing one" (task 32) can't work as written.
updated: 2026-12-22
---

# Open questions

The sign-in and the browser terminal were settled on 2026-12-06 ([decisions.md](decisions.md)).

## The owner's calls from brief 29

Answered on 2026-12-22. Pictures show and stay for viewers that join later, on a wasm built here with Kitty graphics on.
Pictures sent as a path show only after the user says yes. The builds are [task 30](../briefs/done/30-the-servers-copy-keeps-pictures.md)
(done), [task 31](../briefs/done/31-the-page-draws-pictures.md) (done) and [task 32](../briefs/todo/32-ask-before-showing-a-picture-from-a-file.md).

**Open since brief 30 (2026-12-22): how to ask before showing a picture from a file.** Rex 1.0.1 reads the file itself
and streams the picture on as direct data, so Oriel can't tell it from any other picture and the path never arrives
([streams-and-mirror.md](streams-and-mirror.md) has what was measured). Checked again on 2026-12-22 for task 32: a
64x64 PNG sent by path (id 21) and one by temporary file (id 22) both came as `t=d` pieces, and Rex's snapshot held each
one's 16,384 bytes of pixels under the same id, with nothing that says a file was read. Since task 31 the page draws
pictures, so one from a file shows with no question. Either that is fine, or Oriel asks before every picture; task 32
can't be built as it is written, and the stable service isn't updated before this is answered.

## The owner's checks from brief 08

Brief 08 (2026-12-09) was built and checked in a Linux container with headless Chromium, not on the owner's
Windows machine. Two checks wait for it:

- **Ctrl keys in a tab.** Which Ctrl and Ctrl+Shift keys reach the terminal in a Chrome or Edge tab (Ctrl+W, T
  and N are known not to), and whether Ctrl+Shift+C copies or opens the browser's inspector. Record the list in
  [terminal.md](terminal.md).
- **Firefox.** Answered 2026-12-12: Firefox 155 under Playwright opened `http://oriel.localhost:<port>/` on the
  test container, signed in with a fresh link, made a session and ran the terminal (typing, Ctrl+C, Ctrl+W,
  Ctrl+T, a reconnect after a reload). Paste and copy weren't tried: Firefox ignores a synthetic paste, so they go
  with the clipboard check below.
- **Paste and copy with a real clipboard**, in Chrome or Edge and in Firefox: synthetic key presses and paste
  events can't show them.

## Facts to check in the brief that needs them

What Rex tells programs and what they print that xterm.js drops (Kitty pictures, OSC 133) was answered by brief 19
on 2026-12-17: [terminal-features.md](terminal-features.md).

- **Firefox and `oriel.localhost`.** Chromium resolves `*.localhost` to loopback itself (checked with
  Edge on Windows on 2026-12-06), and headless Chromium in brief 08's check; Firefox should too; nobody has
  checked. It is one of the owner's checks above.
- **The installed web app and the cookie.** Chrome and Edge should share the profile's cookies (unchecked)
  with an installed web app, so the token link is followed once per browser profile. The page shell
  brief confirms it.
