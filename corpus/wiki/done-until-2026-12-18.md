---
summary: What was built in Oriel from 2026-12-06 to 2026-12-18, one entry per piece of work, moved out of status.md on 2026-12-29 when that page reached its length limit. The cleaned fork, the scaffold, the Rex client, streams and mirror, access, viewers, the terminal, the mouse, the message box, the libghostty mirror, session status, the ui-sdk trial and the avatars.
updated: 2026-12-29
---

# Done from 2026-12-06 to 2026-12-18

The entries after these, and what is next, are in [status.md](status.md).

- 2026-12-06: fork of lexlapax/rweb cleaned of upstream's agent rules and release tooling, after a safety
  scan ([upstream.md](upstream.md)). GitHub repo renamed to Oriel.
- 2026-12-06: grill with the owner; [decisions.md](decisions.md), [glossary.md](glossary.md).
- 2026-12-06: scaffold built (brief 02): workspaces, house-style harness, Fastify health route, the page with a
  theme switch, the systemd service script and the Docker test container ([architecture.md](architecture.md)).
  Verified by the controller the same day: the stable service on 7690 and the test container on 7691 both
  answer from Windows; the stable service now runs a release copied out of the checkout.
- 2026-12-06: logo mark drawn with sprite-gen `pixel-draw`, candidate c2 picked by the owner
  (`design/logo/`).
- 2026-12-06: Rex control client built (brief 03): calls, events, reconnect with the token, the session
  model, `rex` in `/api/health`, a fake Rex for tests and `npm run test:rex` ([rex-client.md](rex-client.md)).
- 2026-12-06: data streams and the mirror built (brief 04): a data connection per block with resume and start-over,
  a headless xterm mirror seeded from the paged vt redraw with epochs, `snapshot()` and `since()`, a quiet re-sync,
  and a streams manager; nothing in a browser route uses it yet ([streams-and-mirror.md](streams-and-mirror.md)).
- 2026-12-06: access built (brief 05): oriel.localhost, the secret file, `npm run link`, Host and Origin checks, the
  cookie gate and the sign-in screen ([access.md](access.md)).
- 2026-12-06: access again built (brief 06): one-time link code, per-origin key, both loopback addresses, the link
  checks who answers.
- 2026-12-07: review sweep finished: writing and interface review, a second security round, code review and two
  simplify rounds; deferred work is in `corpus/todos/` (see log.md, 2026-12-07).
- 2026-12-09: viewers built (brief 07): one WebSocket per viewed block behind the gate, a shared snapshot then
  every byte, slow viewers redrawn, typing through one queue per block, ownership only on request, a limit on
  start-overs, and the mirror's costs measured ([viewers.md](viewers.md)). Built in a Linux cloud container
  against Rex 1.0.1, not in WSL.
- 2026-12-09: the terminal built (brief 08): the sessions routes, a session list with a way to make one, and the
  chosen session's focused block live in xterm.js, with Rex's keys, Windows Terminal's copy and paste, claiming
  on typing and reconnecting; checked in Chromium against the real Rex ([terminal.md](terminal.md)). Built in
  the same container.
- 2026-12-11: the open routes marked on the routes (brief 10): `config.access` and `probe` replace the access
  gate's table of paths ([access.md](access.md)).
- 2026-12-11: socket activation (brief 11): `oriel.socket` holds 127.0.0.1 and [::1] on the stable port across
  restarts and crashes, and the server serves the sockets systemd passes in ([access.md](access.md)).
- 2026-12-16: the mouse and the wheel (brief 15): a probe found Rex's `mouse` and `wheel` payloads
  ([rex-api.md](rex-api.md)); the page sends clicks, drags and notches to a program that asks for the mouse, three
  arrow keys a notch in a full-screen program that doesn't, and leaves Shift and the prompt to the page
  ([terminal.md](terminal.md)); checked in Chromium against the real Rex.
- 2026-12-16: the libghostty spike (brief 18): Ghostty's prebuilt `ghostty-vt.wasm`, bound by hand, decodes Rex's
  snapshot and follows the stream with no row differing, floods included, costs no more than xterm in any case measured
  warm and fails cleanly; the verdict recommends replacing the mirror ([spike-libghostty-mirror.md](spike-libghostty-mirror.md)).
- 2026-12-17: the message box (brief 22): a box under the terminal that sends its text to the open session's block as
  one paste and an Enter, claiming as typing does; Enter sends, Shift+Enter adds a line, a composition's Enter never
  sends; over 32 KiB is refused; disabled while a full-screen program that reports no status has the block; the history
  per session in memory only; an off switch beside the theme switch ([message-box.md](message-box.md)); checked in
  Chromium against the real Rex.
- 2026-12-17: the Kitty pictures spike (brief 19): Rex tells programs it shows Kitty pictures (`TERM=xterm-rex`, the
  graphics query answered `OK`) and passes their bytes on; the page draws nothing in their place, and the rows after a
  picture land too high on the page and in the mirror until a resize or a fresh stream redraws them; a shell and vim
  print nothing else the page needs ([terminal-features.md](terminal-features.md)).
- 2026-12-18: the mirror is libghostty (brief 25): one wasm instance per block from the vendored, pinned
  `ghostty-vt.wasm`, decoded from Rex's snapshot (the vt redraw only as a fallback), a synchronous snapshot for viewers,
  a re-seed only after a picture, a trap or refused call starting the stream over, and a block over 2,000,000 cells
  reported as too large to show; `@xterm/headless` left the server ([streams-and-mirror.md](streams-and-mirror.md));
  checked in Chromium against the real Rex.
- 2026-12-18: session status reaches the page (brief 20): the server attaches every session read only, keeps each
  terminal's OSC 7501 records and title, shows a session's most urgent one with a finish kept as unseen until the page
  says seen, and pushes the list and each change (at most 4 a second) over `GET /api/events`; the page's session list
  reads it in place of the 5 s poll ([session-status.md](session-status.md)); checked against the real Rex and in
  Chromium.
- 2026-12-18: the ui-sdk trial (brief 24): the five wrappers on ui-sdk 0.1.0-beta.25 with the same look (shots the same
  pixel for pixel), a lint block keeping ui-sdk in the wrappers, and the agent bridge: an agent may open a session and
  make one, nothing else, and never sees the message box; its tools go to the browser through WebMCP. The JS grew
  17 KB with the swap and 22 KB with the bridge, gzipped ([ui-sdk-trial.md](ui-sdk-trial.md)).
- 2026-12-18: the avatars (brief 23): one pixel character per session, at most 12, on a 48 px strip between the terminal
  and the message box, its character and tint from the session's id and its pose and mark from its status; they wander,
  meet, ride and hop, a click opens the session, and a drag carries one anywhere before it falls back; reduced motion
  pins them to spots and a switch hides them. Twelve take 0.5 ms a frame at the 95th percentile, and the JS grew 8 KB
  gzipped ([avatars.md](avatars.md)); checked in Chromium against the real Rex.
