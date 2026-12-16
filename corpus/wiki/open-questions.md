---
summary: Questions still open for Oriel, as of 2026-12-12. None blocks a brief; the sign-in (a token link, then a cookie) and the browser terminal (xterm.js) were settled on 2026-12-06 and are in decisions.md. Left to check - on the owner's machine, from brief 08 - which Ctrl keys reach the page's terminal in a Chrome or Edge tab, and paste and copy with a real clipboard (Firefox was answered on 2026-12-12: it opens oriel.localhost and runs the terminal); and, in the briefs that need them, which terminal features Rex's programs use that xterm.js lacks (Kitty graphics, OSC 133) and whether an installed web app shares the browser's cookie.
updated: 2026-12-16
---

# Open questions

Nothing waits on the owner. The sign-in and the browser terminal were settled on 2026-12-06
([decisions.md](decisions.md)).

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

- **Terminal features xterm.js lacks.** Its sequence table has no Kitty graphics and no OSC 133
  (prompt marks). Not checked by brief 08: what Rex's own terminal answers a program that asks, and what a
  shell or editor in Rex prints that xterm.js would drop. xterm.js ignores a sequence it doesn't know. Found by
  brief 18 on 2026-12-16 ([spike-libghostty-mirror.md](spike-libghostty-mirror.md)): Ghostty's VT formatter writes
  Kitty keyboard flags, modifyOtherKeys, OSC 7 and grapheme clustering (2027), which xterm.js 6 ignores, and leaves
  out the title and the cursor shape; Ghostty's prebuilt `ghostty-vt.wasm` is built without Kitty graphics.
- **Firefox and `oriel.localhost`.** Chromium resolves `*.localhost` to loopback itself (checked with
  Edge on Windows on 2026-12-06), and headless Chromium in brief 08's check; Firefox should too; nobody has
  checked. It is one of the owner's checks above.
- **The installed web app and the cookie.** Chrome and Edge should share the profile's cookies (unchecked)
  with an installed web app, so the token link is followed once per browser profile. The page shell
  brief confirms it.
