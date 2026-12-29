---
summary: Where Oriel stands, as of 2026-12-30. The fork is cleaned and pushed, the owner was grilled (decisions recorded), the corpus is started and the logo is drawn and the TypeScript scaffold stands (health route and page, the Rex control client, the stream mirror, access, the viewer socket a page views a block through, and the page's session list and live terminal). The roadmap of briefs in order (spike, scaffold, Rex control connection, data streams and mirror, access, access again (06), viewers, then the terminal before the page shell since a grill on 2026-12-09, two libghostty spikes (18, 19) before the mirror's hardening, then the status feed, avatar art, message box and avatars (20-23) and a ui-sdk trial with its agent bridge (24) since 2026-12-12, the page shell, splits, management, status, themes, README), what that grill settled for them, and which are written; the owner took brief 18's verdict on 2026-12-17, and the mirror moved to libghostty (25, done 2026-12-18), and session status reached the page over an events socket (20, done 2026-12-18), and the page moved from Base UI to ui-sdk with an agent bridge, a trial (24, done 2026-12-18), and an avatar per session walks on a strip over the message box (23, done 2026-12-18); two checks of brief 08 wait for the owner's machine. The message box under the terminal (22) is built. Brief 19's spike found that Oriel drops Kitty pictures and draws the rows after them too high until a redraw; brief 29's spike (2026-12-21) drew them in three of four renderers and recommended xterm.js with a picture layer and a mirror built with Kitty graphics on. The owner said yes on 2026-12-22, and brief 30 built the server's half the same day: its copy of a terminal keeps the pictures. The page draws them in task 31. Since 2026-12-29 the page is told a session's tabs and panes (40) and the server can open, close, rename, choose and split them (41) and make a session for a folder of the owner's list (42); nothing draws them yet.
updated: 2026-12-30
---

# Status

Briefs 01-11 are done (09, 10 and 11 built out of turn: `service:rollback`, the open routes marked on the routes,
and socket activation for the stable service, which waits for the owner's test after a `service:update`), and so is
12 (house-style 1.7.0), 15 (the mouse and the wheel), 16 and 17 (security updates, Node 26), 18 (the libghostty spike),
13 (session reads retry), 19 (the Kitty pictures spike), 20 (session status reaches the page), 21 (the avatar art), 22 (the message box), 23 (the avatars), 24 (the ui-sdk trial) and 25 (the mirror on libghostty). The owner took 18's verdict on 2026-12-17: 25 moved the mirror to libghostty on 2026-12-18, 13 (the session reads' retries) is done on 2026-12-17, and 14 is superseded. 20 put every session's status on an events socket the page's list reads, and 24 moved the page from Base UI to
ui-sdk, a trial with its agent bridge whose verdict the owner takes after Lectern and Orangery; 23 put an avatar per
session on a strip over the box, and the page shell, 26, comes next and is not written yet. Brief 26 (2026-12-21) moved `vite` to 8.4.4, which closed the dev-server advisory; `npm audit` reports 0. Brief 27 (2026-12-21) made the terminal refuse a paste over the socket's limits with a notice, instead of closing the socket, and brief 28 loaded Unicode 11 widths so an emoji is two cells on the page. Brief 29, a spike, compared four ways to draw Kitty pictures ([spike-kitty-pictures.md](spike-kitty-pictures.md)); brief 30 (2026-12-22) built the server's half of it, and tasks 31 (the page draws pictures) and 32 (ask before one from a file) are written. Two checks of brief 08 wait for the owner's machine ([open-questions.md](open-questions.md)).

## Done so far

What was done from 2026-12-06 to 2026-12-18 is in [done-until-2026-12-18.md](done-until-2026-12-18.md).

- 2026-12-21: the Kitty pictures spike (brief 29): libghostty-vt built from source with Kitty graphics on keeps a
  picture and Rex's rows; wterm, a canvas of our own and xterm.js with a picture layer drew brief 19's picture with
  Rex's rows, ghostty-web drew none, and the mirror's re-seed erased every picture. Verdict: xterm.js with a layer,
  and the mirror on the Kitty-on wasm ([spike-kitty-pictures.md](spike-kitty-pictures.md)); the build is a todo.
- 2026-12-22: the server's copy keeps pictures (brief 30): the mirror runs a wasm built here with Kitty graphics on, a
  snapshot carries each picture and its places, and a picture the copy refuses starts the stream over, at most twice a
  minute. Rex sends a picture named by a path on as plain data
  ([streams-and-mirror.md](streams-and-mirror.md)).
- 2026-12-22: the page draws pictures (brief 31), on a canvas over xterm.js, with Rex's rows, after a reload and in a
  second tab too ([terminal.md](terminal.md)). One from a file shows
  without a question too, the owner's call; task 32, which was to ask first, is dropped.
- 2026-12-24: typed and pasted text arrives as meant (brief 33): plain line ends in a paste, text with no key press
  (emoji, dictation) sent, and the focus said on each new socket ([terminal.md](terminal.md)).
- 2026-12-24: the message box stays open for a program that reports its status, and a click on the open session keeps
  its text (brief 34; [message-box.md](message-box.md), [session-status.md](session-status.md)).
- 2026-12-24: the page says why a terminal won't come back (brief 35): a 404 from Rex closes the block, an ended
  sign-in shows the sign-in screen ([viewers.md](viewers.md), [access.md](access.md)).
- 2026-12-24: composed and dictated text over 32 KiB is refused with a notice, as a paste is, and the terminal stays
  connected (brief 36; [terminal.md](terminal.md)).
- 2026-12-25: a page that is reloaded or closed gives the focus back (brief 37), so the program in the terminal hears
  that it went and came back ([viewers.md](viewers.md)).
- 2026-12-25: a click on the open session says when the session has no block to show (brief 38); the terminal and the
  message box's text stay ([terminal.md](terminal.md)).
- 2026-12-29: the feed carries each session's windows and splits, not drawn yet (brief 40; [session-status.md](session-status.md)).
- 2026-12-29: the server opens, closes, renames, chooses and splits tabs and panes, with no button for it yet (brief 41;
  [access.md](access.md#the-routes-for-tabs-and-panes)).
- 2026-12-30: a session can be made for a folder of the owner's list, and its shells start there; nothing on the page
  offers it yet (brief 42; [access.md](access.md#the-routes-for-folders)).

## Briefs in order

Briefs are written one or two ahead, so each starts from what the one before it found. Run in order.

| # | Brief | Written |
| --- | --- | --- |
| 01 | Spike: reach Rex from a container, measure the format redraw against the stream | done |
| 02 | Scaffold: workspaces, house style, Fastify, Vite + React + Base UI + Tailwind, systemd service, test container | done |
| 03 | Rex client: the control connection (calls, events, reconnect, the session model) | done |
| 04 | Data streams and the mirror: tickets, handshake, resume, rex1 splitting, the paged format redraw, the headless mirror | done |
| 05 | Access: the token link and cookie, Host and Origin checks | done |
| 06 | Access: a one-time link code, a per-origin key, both loopback addresses | done |
| 07 | Viewers: the browser protocol, first screen from the mirror, fan-out, resize, typing | done |
| 08 | Terminal: a plain list of sessions and one block of the chosen one live in xterm.js (redraw, output, keys, paste, copy, reconnect) | done |
| 09 | `npm run service:rollback`: swap the live release with the one before it | done (took number 09 out of turn on 2026-12-11; the planned briefs below moved down one) |
| 10 | Access: the open routes marked on the routes (`config.access`), not in a table in the gate | done (promoted from a todo on 2026-12-11; the planned briefs below moved down one again) |
| 11 | Socket activation: `oriel.socket` holds the stable service's port across restarts and crashes | done (promoted from a todo on 2026-12-11; the planned briefs below moved down one again) |
| 12 | House-style 1.7.0: dependency install scripts run only when approved | done |
| 13 | Session reads try again after a failure (its mirror half went to 25) | done (2026-12-17) |
| 14 | A large terminal doesn't stall the others: the snapshot bounded by cells | superseded (2026-12-17): libghostty meets its targets; its `too_large` rule moved to 25 |
| 15 | The mouse and the wheel in the terminal | done |
| 16 | Security updates: Node 24.24.0 and the dev tools | done |
| 17 | Node 26.15.0 and npm 11.21.3, in the image and locally | done |
| 18 | Spike: libghostty-vt for the mirror (decode Rex's snapshot, follow the stream, costs) | done (2026-12-16): replace the xterm mirror with libghostty; the owner agreed on 2026-12-17 |
| 19 | Spike: Kitty images, and what Rex tells programs | done (2026-12-17): Oriel loses pictures and shifts the rows after them; the images todo follows |
| 20 | Session status reaches the page: Rex's program status and titles kept on the server, pushed over an events socket | done (2026-12-18) |
| 21 | Avatar art: three pixel characters and their marks | done |
| 22 | A message box under the terminal | done |
| 23 | Avatars on the message box | done (2026-12-18) |
| 24 | ui-sdk in place of Base UI, with the agent bridge (a trial the owner started in Oriel, Lectern and Orangery) | done (2026-12-18): keep, the owner decides after all three apps |
| 25 | The mirror is libghostty: one wasm instance per block, vendored and pinned; pictures re-seed it | done (2026-12-18) |
| 26 | Page shell: Rex for Mac's layout, sessions sidebar, tabs, web app manifest and icons from the pixel grid | later |
| 27 | Split panes: a window's layout drawn live, focus, borders | later |
| 28 | Managing sessions, tabs and panes; the session picker; Oriel's keys | later |
| 29 | Status shown: working / waiting / done in the sidebar, the tab's title and its icon, from 20's feed | later |
| 30 | Themes: Rex's colours, theme picker, tab position | later |
| 31 | README for Oriel (upstream's Zig and docs were removed on 2026-12-06, kept in the `upstream-reference` tag) | later |

Reordered on 2026-12-06: the Rex client is split in two; Access comes before anything that puts Rex
behind a route the browser reaches, since every `service:update` puts the stable service on 7690 in
front of the owner's sessions; the logo and icons join the page shell, whose manifest needs them.
Reordered again on 2026-12-06: the security review put a second access brief (06) before the viewers, and
the later briefs moved down one. Reordered on 2026-12-09 in a grill with the owner: the terminal (now 08) comes
before the page shell (now 09), so Oriel is usable sooner and the shell is designed around a real terminal.
On 2026-12-11 `service:rollback` took 09 out of turn, and the planned briefs moved down one again.
Later that day the route flags todo took 10, and they moved down one more.
The socket activation todo then took 11, and they moved down one again.
House-style 1.7.0 took 12, and on 2026-12-12 three todos became 13 to 15 and the
dependency audit took 16 and Node 26 took 17, so the page shell is now 18 and the ones after it follow.
Later on 2026-12-12 two spikes took 18 and 19: Ghostty now ships a prebuilt `ghostty-vt.wasm`, which may let the
mirror decode Rex's own snapshot, so 18 runs before 13 and 14 and says whether they stand. The page shell is now 20.
The same evening the owner asked for pixel avatars, one per session, walking on a message box under the terminal:
20 to 23 are the status feed, the art, the box and the avatars, and the page shell is now 24. Later that evening the
owner asked to try ui-sdk in three apps: it took 24, after the message box so it moves that too, and the page shell is
now 25. On 2026-12-17 the owner took 18's verdict: the libghostty mirror took 25, and the page shell is now 26.
Other pages name the planned briefs by name, not number, since the numbers keep moving.

On 2026-12-29 the owner asked for the page to follow the Rex app for Windows
([rex-app-layout-2026-12.md](rex-app-layout-2026-12.md)). The rows "Page shell", "Split panes" and "Managing sessions,
tabs and panes" above are now numbered tasks:

| Task | What | State |
|---|---|---|
| 40 | The page is told a session's tabs and panes | done 2026-12-29 |
| 41 | Oriel can open, close, rename, choose and split | done 2026-12-29 |
| 42 | A session has a folder | done 2026-12-30 |
| 43 | The top bar holds the session and its tabs | waits for its drawing |
| 44 | Panes side by side, each with its header | waits for its drawing |
| 45 | The session-panel pane draws right in Oriel | to do |
| 46 | A figure from the sprites library on the strip | waits for its drawing |

## Settled for the coming briefs (grill, 2026-12-09)

Revisited on 2026-12-29: the shell follows the Rex app for Windows and has no sidebar
([decisions.md](decisions.md)). The entries below are kept as they were written.

- **08, the terminal.** A plain session list (with a way to make a session, so an empty Rex is usable), the
  chosen session's focused block live in xterm.js. The page claims a block when the owner types into it, never
  for opening or looking ([viewers.md](viewers.md)). Copy and paste follow Windows Terminal, and the page asks
  before a tab with live terminals closes ([decisions.md](decisions.md)). It records which Ctrl keys the
  browser keeps, checked on the owner's machine.
- **26, the page shell.** Matches Rex for Mac's look from its screenshots, then one design-critique pass for
  the browser and dark mode; no design competition. The manifest and icons stay here: the owner uses a tab. It keeps
  the message box (22) and the avatars' strip between it and the terminal (23).
- **26, management.** Oriel's own keys are a Ctrl+B prefix declared as its layer in Rex's keymap
  ([decisions.md](decisions.md)).
- **27, status.** From brief 20's feed of Rex's program status (`idle`, `working`, `done`, `blocked`, `error`); a session shows its
  most urgent block (blocked, error, working, done), until a program reports another state. Shown in the
  sidebar, as a count in the tab's title and a dot on its icon; no desktop notifications.

## Waiting on the owner

`npm run service:update`, so the stable service runs the libghostty mirror (brief 25) with pictures kept (30) and drawn (31), the events
socket (brief 20), the ui-sdk page (24) and the avatars (23), and the test
image built with `npm run test:up` checked by the controller. Brief 08's two checks need the owner's machine: which Ctrl keys reach the terminal in a Chrome or
Edge tab, and whether Firefox opens `oriel.localhost` and runs it ([open-questions.md](open-questions.md)).
