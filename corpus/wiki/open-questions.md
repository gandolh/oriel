---
summary: Questions still open for Oriel, as of 2026-12-06. None waits on the owner; the sign-in (a token link, then a cookie) and the browser terminal (xterm.js) were settled that day and are in decisions.md. The facts left to check in the briefs that need them are which terminal features Rex's programs use that xterm.js lacks (Kitty graphics, OSC 133), whether Firefox resolves oriel.localhost, and whether an installed web app shares the browser's cookie.
updated: 2026-12-06
---

# Open questions

Nothing waits on the owner. The sign-in and the browser terminal were settled on 2026-12-06
([decisions.md](decisions.md)).

## Facts to check in the brief that needs them

- **Terminal features xterm.js lacks.** Its sequence table has no Kitty graphics and no OSC 133
  (prompt marks). The terminal view brief checks what Rex's own terminal sends a program that asks, and
  what a shell or editor in Rex prints that xterm.js would drop.
- **Firefox and `oriel.localhost`.** Chromium resolves `*.localhost` to loopback itself (checked with
  Edge on Windows on 2026-12-06); Firefox should too; nobody has checked. The page shell brief checks it, since
  Firefox must keep working.
- **The installed web app and the cookie.** Chrome and Edge should share the profile's cookies (unchecked)
  with an installed web app, so the token link is followed once per browser profile. The page shell
  brief confirms it.
