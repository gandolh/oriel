# Log

## [2026-12-06] maintenance | Fork cleaned
Safety scan of upstream rweb 0.5.0 found nothing shady (one daily call to GitHub's release API;
vendored browser files identical to npm). Removed upstream's agent rules, repostate, hooks,
packaging, release tooling and review records (commit 5720e48). See wiki/upstream.md.

## [2026-12-06] decision | Grill with the owner
Rex runs inside WSL, so Oriel is pure TypeScript on Node (Rex for Windows needs a pipe flag Node
can't set). The page follows Rex for Mac's layout with Rexia's theme picker and tab position.
Oriel runs as a Docker container on 127.0.0.1. Named Oriel; logo by sprite-gen pixel-draw (c2).
Other machines' Rex left for later. See wiki/decisions.md.

## [2026-12-06] maintenance | Corpus started
Spine pages, the Rex API notes, the upstream page, the roadmap; briefs 01 and 02 written.

## [2026-12-06] done | Brief 01 — spike: Rex from a container, the format redraw
A Docker Desktop container as uid 1000 uses Rex's socket through a folder bind mount. The format
vt redraw races the stream by 1-3 ms at ordinary rates and matches top and vi exactly; a flood
makes the race 200+ ms. One stream per block per client (REJECT 0x02). A 127.0.0.1 port is
reachable from other containers. See wiki/spike-rex-from-a-container.md.

## [2026-12-06] decision | Stable on systemd, test builds in Docker; no Ghostty on the server
Revisit after the spike, on the owner's word: the stable Oriel is a systemd user service on 7690,
test builds run as Docker containers on 7691. The first screen comes from a headless xterm mirror
seeded from Rex's vt redraw and re-synced when quiet. See wiki/decisions.md.

## [2026-12-06] done | Brief 02 — scaffold
Three npm workspaces (shared, server, web) on house-style 1.3.0, a Fastify 5 server with `GET /api/health`
that serves the built page, a Vite + React + Base UI + Tailwind 4 page with the logo and a Light / Dark /
System switch, `scripts/service.mjs` with the systemd unit template, and a Dockerfile and compose file for
the 7691 test container. See wiki/architecture.md.

## [2026-12-06] maintenance | Brief 02 verified by the controller
`npm run check` passes. `npm run test:up` served health, the page and the logo on 7691, reached from
WSL and from Windows, and `test:down` stopped it. `npm run service:install` left `oriel` active on 7690,
reached from Windows (Invoke-WebRequest) and rendered in headless Chrome in WSL. One fix: the stable
service now runs a release copied out of the checkout, because `tsc -b` rewrites `server/dist` on every
`check:fast`. See wiki/architecture.md.

## [2026-12-06] decision | A token link for the page; xterm.js; roadmap reordered
After the research on local web terminals, the owner chose a token link swapped for a cookie, even on
127.0.0.1, since other containers reach the port. xterm.js draws terminals; Rex's `client.key` encodes
keys, so its missing Kitty keyboard protocol doesn't matter. The Rex client is split into briefs 03
and 04, and Access moves ahead of anything that puts Rex behind a browser route. See
wiki/decisions.md and wiki/status.md.

## [2026-12-06] done | Brief 03 — Rex client: the control connection
`server/src/domain/rex/` holds `RexClient` (one WebSocket over Rex's unix socket: calls, events combined with
state results by `seq`, ping, reconnect with the token, `rex-down` and `incompatible` states) and `SessionModel`
(session list and attached views, kept current and re-read on every reset). `/api/health` reports `rex`. Tests
run against a fake Rex; `npm run test:rex` ran against the real Rex with one `oriel-test-` session and left the
session list as it found it. See wiki/rex-client.md.

## [2026-12-06] maintenance | Brief 03 verified; prompts now refused
The controller re-ran `npm run check` and `npm run test:rex` (Rex's session list unchanged), saw the test
container and the updated stable service both report `rex.state: "ready"` on revision 31, and found no
token in the service's journal. One change on review: Oriel now answers `client_prompt_requested` with
`not_supported`, as Rex's document says an app that can't show a prompt should; that takes only Oriel out
of the prompt. Brief 03's outcome note describes the earlier silence. See wiki/rex-client.md.

## [2026-12-06] done | Brief 04 — Data streams and the mirror
`server/src/domain/rex/data-stream.ts` opens a block's terminal stream (ticket, HELLO, RESUME with the exact raw
count, start over with a new ticket at most once per trigger, the close table); `server/src/domain/mirror/`
holds the `@xterm/headless` block mirror (seeded from the paged vt redraw, epochs and positions, `snapshot()`
and `since()`, one re-seed per trigger from a quiet text check) and the streams manager. The fake Rex serves
`/api/data`. `npm run test:rex` ran a test session through a mirror, a dropped data socket and a destroy, and
left Rex's session list as it was. See wiki/streams-and-mirror.md.

## [2026-12-06] maintenance | Brief 04 verified; Prettier had been skipping the TypeScript
The controller re-ran `npm run check` and `npm run test:rex` (session list unchanged), and the test
container and the updated stable service both report Rex ready. Found on review: `.prettierignore`
listed upstream's `src/` unanchored, which matches every folder named `src`, so `format:check` had
checked none of `server/src`, `web/src` or `shared/src` since brief 02. The paths are now anchored to
the root (commit 8663076); ESLint and knip were not affected.

## [2026-12-06] decision | Oriel's own name, and the token in the fragment
Before brief 05 was built: Oriel is served at `http://oriel.localhost:<port>/` so its cookie goes to no
other local server (cookies ignore ports; a container's web UI on `127.0.0.1` would receive it), and the
link carries the token after `#`, which browsers never send, so it can't reach a log. Headless Chrome in
WSL and Edge on Windows both load `oriel.localhost` from the WSL service. Only `npm run link` prints a
link. See wiki/decisions.md.

## [2026-12-06] done | Brief 05 — Access
Oriel is served at `oriel.localhost:<port>`: a Host check (421, a 308 for page loads on `127.0.0.1` or
`localhost`, `/api/health` open there), an exact Origin check on writes and upgrades, a host-only per-port
cookie traded for the token in the link's fragment, a gate on every `/api` route but the exchange and health,
the security headers with a hashed inline script, `npm run link`, and a secret file (`0600`, made at first
start). The test container keeps its own secret on a volume. See wiki/access.md.

## [2026-12-06] maintenance | Upstream's Zig bridge removed
On the owner's word, ahead of brief 13: `src/`, `docs/`, `tools/`, `tests/`, `assets/`, `build.zig`,
`build.zig.zon` and the binary's `THIRD-PARTY-NOTICES.md` are deleted, and their entries leave the ignore
lists and lint configs. The annotated tag `upstream-reference` marks the last commit that has them; read
with `git show upstream-reference:<path>`. Brief 13 is now only the README. See wiki/upstream.md.

## [2026-12-06] decision | Access revisited after the security review
The review found the `oriel_<port>` cookie reaches any local server the browser opens as
`oriel.localhost:<its port>` and still works after sign-out, and that Chromium tries `::1` first for
`*.localhost` (checked in WSL). Brief 06 replaces the secret in the link with a one-time 5-minute code, adds
a per-origin key beside the cookie, binds both loopback addresses and makes `npm run link` check who answers.
The later briefs move down one (viewers is 07, the README 14). See decisions.md.

## [2026-12-06] maintenance | Review fixes, first batch
From the 2026-12-06 review: the gate decides on the route Fastify matched (an absolute-form or `#`-cut target
skipped it), `npm run dev` has its own secret file (`secret-dev`), `web/dist` resolves with
`fileURLToPath`, a link pasted into an open tab signs in and a refused link says so, `.env` files at any
depth stay out of the Docker build, the test container drops its capabilities and runs read-only, and the
Vite dev server binds `127.0.0.1` with CORS off. Commits e6b70ad to e10bb79.

## [2026-12-06] done | Brief 06: a one-time link code, a per-origin key, both loopback addresses
`npm run link` prints a 5-minute one-time code and first checks who answers on `127.0.0.1` and `::1`; the page
keeps a per-origin key beside the cookie and the gate needs both; Oriel binds both loopback addresses. Commits
246b983 to 6471a3b. See wiki/access.md.

## [2026-12-07] maintenance | Review sweep finished
The rest of the 2026-12-06 review sweep, after brief 06. Commits e2f6b95 to 3d61604.
- Writing and interface review: stale wiki pages fixed; the page's health line says what is up and what isn't.
- Code comments left after the rewrite removed (rule 24).
- Code-review fixes: a call Rex never saw is told apart from one it may have run; a welcomed stream that closes
  is ended; a failed state read is retried; a welcome without a token drops the old one.
- Second security round: the mirror bounds the CSI counts xterm would loop or copy on (a 16-byte sequence froze
  the server for seconds); the identity proof names the public port and the address; error replies carry the
  security headers and a fixed message; `ORIEL_HOST` is loopback-only outside the test container; `[::1]`
  page loads redirect.
- WSL's wall clock jumps by seconds, so tests and the resume window run on the monotonic clock. The flaky
  start-over test is closed.
- The release is built from empty `dist/` folders.
- Two /simplify rounds, with no behaviour change beyond these:
  - a failed reread retries only what failed;
  - the page's polls sleep in a hidden tab;
  - a health answer is given up after 30 seconds.
- The link script and the server now share one minter.
- Deferred to todos:
  - mirror-and-session-redesign-notes;
  - route-level-access-flags;
  - socket-activation;
  - viewers-notes-from-the-review.

## [2026-12-09] done | Brief 07: viewers
Promoted from the roadmap and two todos, with the calls the owner would have been asked written into the brief
(the owner was away), then built. A page views a block through one WebSocket at
`/api/sessions/:sessionId/blocks/:blockId/view` (`oriel.view.v1`, behind the gate): a hub per block shares one
snapshot among joining viewers, then sends every byte past it; a viewer 4 MiB behind is redrawn once drained;
typing and sizes go to Rex through one queue per block; Oriel takes a block only on `resize` with `claim`. The
mirror announces resizes, themes and exits in stream order, and a stream starts over at most 3 times a minute.
Measured: a snapshot with a full scrollback blocks 393 ms at 1000x1000 and the screen alone 3.9 s at 5000x5000
(todo snapshot-cost-at-large-sizes). Built in a Linux cloud container with Rex 1.0.1 installed from its signed
package; the container has no IPv6, so the 9 tests that bind `::1` didn't run. Commits 107a2d4 to b809a48 and
the corpus commit after them. See wiki/viewers.md.

## [2026-12-09] decision | Grill on the briefs after 07
Seven questions with the owner. Settled: the terminal comes before the page shell (now 08 and 09); the page
claims a block when the owner types into it (revisits brief 07's "only on request", wiki/viewers.md); copy and
paste follow Windows Terminal; Oriel lives in a browser tab, so the browser keeps Ctrl+W, Ctrl+T and Ctrl+N and
Oriel's own keys are a Ctrl+B prefix (new entry in wiki/decisions.md); the shell matches Rex for Mac's look from
its screenshots, without a design competition; status shows in the sidebar and the tab's title and icon, with no
desktop notifications. The rest is in wiki/status.md under "Settled for the coming briefs".

## [2026-12-09] done | Brief 08: the terminal
Written from the grill's calls and built. `GET /api/sessions`, `POST /api/sessions` (one shell, an optional label,
an idempotency key) and `POST /api/sessions/:sessionId/attach` (the active window's focused block); a `focus`
viewer message to `block.event`. The page lists the sessions, makes one, and shows the chosen session's block in
xterm.js 6 (WebGL, DOM fallback, lazily loaded): keys caught before xterm.js and sent as `client.key`, Ctrl+C
copying a selection and Ctrl+V pasting through the browser's paste event, the block claimed only before typing
when its size doesn't fit, reconnecting after 1, 2, 4, then 10 s, Rex's colours, the browser's prompt before a
live tab closes, and the CSI counts bounded as on the server. Not as written: the counts through xterm.js's core
parser hook, and `composing` always false. A browser check (`corpus/verify/08-terminal/`) passed 14 of 14 in
Chromium against the real Rex; the viewers live test now covers a claim. Still the owner's to check: the Ctrl
keys in a tab, and Firefox. Commits 474b341, eb05db7, 13e0edf and the corpus commit after them. See
wiki/terminal.md.

## [2026-12-11] done | Brief 09: service:rollback
Promoted from the service-rollback todo and built. `npm run service:rollback` swaps the live release with
`app.prev`, rewrites the unit, restarts and shows the status; it refuses without a previous release or an
installed unit. Tested against a temp data folder and a fake `systemctl`, never the real install. Still the
owner's: run it once after the next `service:update`, and again to go forward.

## [2026-12-11] done | Brief 10: open routes marked on the routes
Promoted from the route-level-access-flags todo and built. The access gate no longer keeps a table of open paths:
the session routes carry `config: { access: "open" }`, health carries `probe: true` beside it, and the gate reads
the matched route's config. Unknown paths and other spellings of an open path stay gated, and the existing access
tests pass unchanged. A new test file covers the flags on test routes; its open cases failed on the old gate. The
planned briefs moved down one (the page shell is 11). Still the owner's: after the next `service:update`, check the
page signed out, a sign-in link and the health probe. See wiki/access.md.

## [2026-12-11] done | Brief 11: socket activation for the stable service
Promoted from the socket-activation todo and built. `service.mjs` writes an `oriel.socket` unit beside the service,
holding 127.0.0.1 and [::1] on the service unit's `ORIEL_PORT`; install starts the socket, then the service; update
moves an install without the socket onto it; remove takes both down. The server serves the sockets systemd passes in
and refuses any that is not loopback on its port. Tested with a fake `systemctl` and with the built server under
`systemd-socket-activate` on free ports, never the real install. The planned briefs moved down one (the page shell
is 12). Still the owner's: `npm run service:update`, then the port held during a restart, the page, sign-in and a
terminal; the first rollback after that update fails to start the old release (a question on the board). See
wiki/access.md.

## [2026-12-11] change | Brief 11 follow-ups: rollback refusal, test skip
`service:rollback` refuses, changing nothing, when the release before is one from before socket activation (no
`release.json`, which install and update now write): it would bind the port itself and could not start while
`oriel.socket` holds it. The socket activation test skips on a machine without `systemd-socket-activate`. Still the
owner's: right after the migrating update rollback refuses; after a second update it works. See wiki/architecture.md.

## [2026-12-11] done | Task 12: dependency install scripts run only when approved

abdb94a. house-style 1.7.0: `npm ci` fails on an install script `package.json` has not reviewed. root: denied `esbuild`. See [the brief](briefs/done/12-house-style-1-7-0-install-scripts-run-only-when-approved.md).

## [2026-12-12] verify | Briefs 08-11 tried on this machine

The controller ran the stable service's migrating update and the checks in the test notes: 09 (rollback swaps and
swaps back), 10 (signed-out refusals, the sign-in screen in Chromium and Firefox) and 11 (the port held through a
restart) passed and closed. Brief 08 passed in Chromium and Firefox on the test container; which Ctrl keys a real
Chrome or Edge tab keeps, and the clipboard, stay the owner's. See wiki/open-questions.md.

## [2026-12-12] todo | Tasks 13 to 15 filed from the three open todos

[13](briefs/done/13-session-reads-try-again-after-a-failure.md), [14](briefs/superseded/14-a-large-terminal-does-not-stall-the-others.md), [15](briefs/done/15-the-mouse-and-the-wheel-in-the-terminal.md): the mirror's one way to fail, the snapshot bounded by cells, and the mouse and the wheel. Rex's `rex api describe block.event` names the two events and refuses a wrong payload, so the mouse brief starts with a probe in a test session and has a fallback. The planned briefs move down: the page shell is 16.

## [2026-12-12] todo | Task 16 filed: security updates: Node 24.24.0 and the dev tools

The owner asked for an audit of every dependency, not only npm's, with upgrades where there is a known fault, the end of support or a fix we need. `npm audit` reports 11 findings here. [Task 16](briefs/done/16-security-updates-node-24-24-0-and-the-dev-tools.md) has the versions, the reasons and the checks. The new versions were only resolved in a copy of the lockfile; nothing was installed or changed here. The planned briefs in [status.md](wiki/status.md) move down one: the page shell is 17.

## [2026-12-12] todo | Task 17 filed: Node 26.15.0 and npm 11.21.3

The owner asked to move every repo to Node 26, and npm with it. [Task 17](briefs/done/17-node-26-15-0-and-npm-11-21-3-in-the-image-and-locally.md) has the files and the versions; it comes after Task 16. npm 11.21.3 comes with Node 26, and npm 12 waits for Node 27. In a trial run in a container, 12 web tests failed over Node's own `localStorage`; the brief has the cure. No code or version changed here.

## [2026-12-12] todo | Tasks 18 and 19 filed: two libghostty spikes

The owner asked whether libghostty could improve Oriel. Ghostty now ships a prebuilt `ghostty-vt.wasm`: the file
fetched on 2026-12-12 has no imports, compiles in Node 24 and exports the snapshot decoder, the formatter, Kitty
graphics and a render state. That answers the "needs Zig to build" half of the decision against decoding Rex's
snapshot, so [Task 18](briefs/done/18-spike-libghostty-vt-for-the-mirror.md) measures whether the mirror can decode
it and follow the stream with no redraw; it runs before 13 and 14, which harden the xterm mirror.
[Task 19](briefs/done/19-spike-kitty-images-and-what-rex-tells-programs.md) checks what Rex tells programs (Kitty
images above all) and what Oriel's xterm.js drops. The browser keeps xterm.js until those answer. decisions.md is
unchanged. The planned page shell is now 20.

## [2026-12-12] todo | Tasks 20 to 23 filed: session status, avatar art, a message box, avatars

The owner asked for small pixel avatars, one per Rex session, that walk along the bottom of the page, show what the
session's program is doing, open the session on a click and can be dragged; then for a message box under the terminal
to type commands or messages in, which the avatars treat as their floor. Compared against a terminal program in a Rex
pane (leaf's way) and Rex's Lua, only the page can drag, hover, open and walk across panes: Rex's Lua has no way to
draw, as its `rex` table, read through `rex config check`, shows. Claude Code 2.1.337 reports its status with OSC 7501,
and the server already receives every block event, so
[20](briefs/done/20-session-status-reaches-the-page.md) keeps status on the server and pushes it to the page;
[21](briefs/done/21-avatar-art-three-pixel-characters-and-their-marks.md) draws three original characters with an owner
look stop; [22](briefs/done/22-a-message-box-under-the-terminal.md) is the box; and
[23](briefs/done/23-avatars-on-the-message-box.md) the avatars, on a strip between the terminal and the box (the owner's
pick). The planned page shell is now 24, and the status brief shows what 20 feeds.


## [2026-12-12] todo | Task 24 filed: ui-sdk in place of Base UI, with the agent bridge

The owner asked to try Vercel's ui-sdk in three apps, Oriel, Lectern and Orangery, to learn whether it helps before anything changes elsewhere, and to include its agent bridge in all three. [Task 24](briefs/done/24-ui-sdk-in-place-of-base-ui-with-the-agent-bridge.md) moves the wrappers to `0.1.0-beta.25` after Task 22, so the message box moves too and the page shell is built on ui-sdk. An agent may open and make sessions, never close anything or type into a terminal; the message box is hidden from it. Tried first in a copy: the web tests pass once `TextField` uses ui-sdk's `Input`, and the bridge runs in jsdom. The page shell is now 25. No code changed here.

## [2026-12-14] done | Task 16: security updates, Node 24.24.0 and the dev tools

`npm audit` went from 11 findings (2 critical) to 0: `concurrently` 10.1.0, `@fastify/static` 10.1.10 with `glob` 14 and `minimatch` 11, `eslint` 10.17.0 and `typescript-eslint` 8.75.0 on house-style 1.9.0. The `Dockerfile` names `node:24.24.0-slim`. The full check passes (51 files, 432 tests). The image build is the controller's step. [Task 16](briefs/done/16-security-updates-node-24-24-0-and-the-dev-tools.md).

## [2026-12-14] done | Task 17: Node 26.15.0 and npm 11.21.3

`.nvmrc`, the `Dockerfile` (`node:26.15.0-slim`), `engines` and `@types/node` 26.6.12 move to Node 26; Vitest turns Node's own `localStorage` off so the web tests see the test environment's. The full check passes on 26.15.0 with the same 432 tests. The image build is the controller's step; the stable service moves with `npm run service:update` after the machine's Node does. [Task 17](briefs/done/17-node-26-15-0-and-npm-11-21-3-in-the-image-and-locally.md).

## [2026-12-16] done | Task 21: avatar art, three pixel characters and their marks

The owner picked walker c2, hopper c1 and flyer c3 at the look stop (2026-12-15). `design/avatars/` holds every frame's grid and render (9 per character, 11 marks), and `node design/avatars/pack.mjs` writes `web/src/features/avatars/sprites.generated.ts` (idempotent) with a test beside it; the candidates folder is removed. Frames beyond the idle and the walk cycle were derived by hand from the picked grids after the model's draws failed its gates. The full check passes (52 files, 438 tests). [Task 21](briefs/done/21-avatar-art-three-pixel-characters-and-their-marks.md).


## [2026-12-16] done | Task 15: the mouse and the wheel in the terminal

A probe in an `oriel-test-` session found Rex's `mouse` and `wheel` payloads (candidate field names tried one at a time against a program printing what it reads), so the page sends events and the fallback wasn't needed; `rex-api.md` has the shapes and what Rex refuses or ignores. The viewer protocol gains `mouse` and `wheel`, sent as `block.event` through the typing queue; the page gives clicks, drags and notches to a program that asks for the mouse, three arrow keys a notch to a full-screen program that doesn't, and leaves Shift, the prompt and Ctrl+wheel to the page and the browser. The live test's cleanup now destroys its session before the app closes the Rex connection. `npm run check` passes (53 files, 461 tests; 52 and 438 before), `npm run test:rex` passes, and `corpus/verify/15-mouse/browser-check.mjs` passed 10 of 10 in Chromium against the real Rex. [Task 15](briefs/done/15-the-mouse-and-the-wheel-in-the-terminal.md).

## [2026-12-16] done | Task 18: spike, libghostty-vt for the mirror

Ghostty's prebuilt `ghostty-vt.wasm` (`tip`, commit `5d1dc62`; no tagged release ships it), bound by hand in TypeScript, decoded Rex 1.0.1's snapshot with no row differing from `format` text (a shell, `vi` with the main screen behind it, a 96,000-row history, 250x60, 1000x1000) and followed the stream with no redraw and no row differing (20 steady runs, 20 floods of `seq 1 3000000`, `vi`, live resizes). Its VT formatter gives xterm.js the same screen, history, cursor, alternate screen and modes; soft-wrapped rows must go out joined (`UNWRAP`) for xterm to reflow them; it costs no more than xterm in any case measured warm on the same machine, bounds every hostile count itself, and refused 1,551 damaged snapshots cleanly. Verdict: replace the xterm mirror with libghostty, one instance per block, the wasm vendored and pinned by hash; brief 13 needs rewriting (its retries half stands) and 14 is superseded. `decisions.md` is unchanged until the owner decides. `npm run check` passes (53 files, 461 tests). [Task 18](briefs/done/18-spike-libghostty-vt-for-the-mirror.md), [spike-libghostty-mirror.md](wiki/spike-libghostty-mirror.md).

## [2026-12-16] todo | A large paste closes the viewer socket for good

Seen while reading the terminal code for brief 22: `paste()` sends the clipboard with no size check, and a text over
the viewer's limits closes the socket with no reconnect. [todo](todos/a-large-paste-closes-the-viewer-socket.md)

## [2026-12-17] done | Task 22: a message box under the terminal

A box under the terminal, the full width of its pane, sends its text to the open session's focused block in one go: one `paste`, then Enter pressed and released, through the terminal's own input, so it claims the block only when the sizes differ, as typing does. Enter sends, Shift+Enter adds a line, an Enter ending a composition never sends, empty text sends nothing, and text over 32 KiB of UTF-8, or whose message would pass 64 KiB once escaped, is refused with a message. While the block shows the alternate screen and no program reports a status the box is disabled and hands the focus to the terminal; Up and Down walk the texts sent per session, in memory only; Escape returns to the terminal; a switch beside the theme switch hides it, the one thing stored. Each line the box grows is a resize of the block. `npm run check` passes (57 files, 494 tests; 53 and 461 before), and `corpus/verify/22-message-box/browser-check.mjs` passed 12 of 12 in Chromium against the real Rex. [Task 22](briefs/done/22-a-message-box-under-the-terminal.md), [message-box.md](wiki/message-box.md).

## [2026-12-17] done | Task 19: spike, Kitty images and what Rex tells programs

Probes in `oriel-test-19-` sessions found that Rex 1.0.1 sets `TERM=xterm-rex`, `COLORTERM=truecolor` and `TERM_PROGRAM=rex`, answers the Kitty graphics query with `OK` (raw bytes, a PNG file and a temporary file alike), XTVERSION with `rex 1.0.1`, DA1 with `ESC [ ? 62 ; 22 c` (no sixel), and passes a picture's APC `G` sequences to Oriel byte for byte. Its snapshot keeps the picture's pixels; its vt redraw doesn't. In Chromium, Oriel's page draws nothing where the picture is, and since xterm.js doesn't move the cursor past it, the rows after a 4-row picture land 3 high on the page and in the server's mirror until a resize or a fresh stream redraws them. Brief 18's prebuilt wasm (Kitty graphics off) drifts the same way when it follows the stream, an exception to its "exact from the first byte". bash and vim 8.2 print nothing else the page needs. Verdict: Oriel loses pictures today; the follow-up spike is [images-in-the-browser](todos/images-in-the-browser.md). `npm run check` passes (57 files, 494 tests, as before). [Task 19](briefs/done/19-spike-kitty-images-and-what-rex-tells-programs.md), [terminal-features.md](wiki/terminal-features.md).

## [2026-12-17] decision | The mirror moves to libghostty

The owner took brief 18's verdict: the server's mirror becomes libghostty-vt, one wasm instance per block, vendored and pinned ([decisions.md](wiki/decisions.md), revisited). [Brief 25](briefs/done/25-the-mirror-is-libghostty.md) builds it. Brief 13 is rewritten to its retries half, as [Task 13: session reads try again after a failure](briefs/done/13-session-reads-try-again-after-a-failure.md); brief 14 is [superseded](briefs/superseded/14-a-large-terminal-does-not-stall-the-others.md), and its `too_large` rule moved into 25. The planned page shell is now 26, and the planned briefs after it moved down one.

## [2026-12-17] done | Task 13: session reads try again after a failure

The reset read, the refresh of one attached view and the session-list read now share `retryWithBackoff` (`server/src/lib/backoff.ts`, 0.5 s doubling to 10 s, jittered). Before, only the reset read retried; the other two logged and left the state stale until something else touched the session. A client that leaves `ready` or resets ends every pending retry, and a newer event for the same view or the list replaces a pending wait. `RexDisconnected` is still not retried. `npm run check` and `npm run test:rex` pass (57 files, 501 tests; 494 before). [Task 13](briefs/done/13-session-reads-try-again-after-a-failure.md), [rex-client.md](wiki/rex-client.md).

## [2026-12-18] done | Task 25: the mirror is libghostty

The server's copy of each block is now a libghostty-vt terminal in a wasm instance of its own, from the vendored `ghostty-vt.wasm` (`tip` at `5d1dc62`) the server checks against its manifest at start. Rex's `GHOSTSNP` snapshot is decoded in stages and must end at the first nonce-marked `resize`; one that doesn't decode, or is over 32 MiB, falls back to the vt redraw. `snapshot()` is one synchronous formatter call (the primary screen first from a copy while the alternate one is up) and carries the program's unfinished sequence for the viewer. The only quiet re-seed follows a Kitty picture; a trap or a refused call starts the stream over; a block over 2,000,000 cells keeps no copy and its viewers are told it is too large to show. `@xterm/headless` and the server's bounded counts are gone. `npm run check`: 58 files, 508 tests, all passing but the 13 that need `::1`, which the container lacks (as before); `npm run test:rex` passes and compares a live snapshot with `format` text. Costs with history full: 2, 8 and 35 ms a snapshot at 80x24, 250x60 and 1000x1000, 229 ms at 1000x1000 with the alternate screen up, over its 150 ms target ([todo](todos/alternate-screen-snapshot-at-large-sizes.md)). Checked in Chromium against Rex; that check also found the page drawing an emoji one cell wide ([todo](todos/emoji-width-in-the-page.md)). [Task 25](briefs/done/25-the-mirror-is-libghostty.md), [streams-and-mirror.md](wiki/streams-and-mirror.md).

## [2026-12-18] done | Task 20: session status reaches the page

The server now attaches every Rex session, read only, keeps each terminal block's OSC 7501 records and title (read once, then followed by Rex's block events, read again after a reset), and shows each session's most urgent record: blocked, error, working, done, idle. A session that leaves working or blocked shows done (or error) as unseen until a program works again or the page says seen (`POST /api/sessions/:sessionId/seen`). `GET /api/events` (protocol `oriel.events.v1`, the key as a protocol entry) sends Rex's state and the whole list on open, then each changed session at most 4 times a second, the latest winning; the page's session list reads it in place of the 5 s poll and reconnects after 1, 2, 4, then 10 s, keeping the last list. Probes on the real Rex found that attaching is read only, that the two reads don't wake an idle terminal and work unattached, and that `session.destroy` needs the session attached. `grep -rn POLL_MS web/src` still finds the health check's own poll, outside the brief. `npm run check`: 62 files, 563 tests, all passing but the 13 that need `::1`, as before; `npm run test:rex` passes with a live events test; checked in Chromium against Rex. [Task 20](briefs/done/20-session-status-reaches-the-page.md), [session-status.md](wiki/session-status.md).

## [2026-12-18] done | Task 24: ui-sdk in place of Base UI, with the agent bridge

The page's five wrappers (`Button`, `RadioGroup`, `Switch`, `TextField`, `TextArea`) are on ui-sdk 0.1.0-beta.25 (`@ui-sdk/react` and `@ui-sdk/core`, pinned exactly) with the same names, props and classes; `@base-ui/react` is gone, ui-sdk's `layer.css` is imported first, and the page has a `csp-nonce` meta with no nonce. Shots in light and dark were the same pixel for pixel, and a keyboard walk passed on the built server (the container had no Docker for the test container). An ESLint block keeps `@ui-sdk/*` in the wrappers and `web/src/agent/`, since check-base-ui sees only Base UI. The agent bridge lets an agent in the owner's browser open a session and make one, nothing else; the theme and the message box's off switch are refused, and the box is `data-agent-hidden`. Its tools go to the browser through WebMCP where it has it. JS gzipped: 234,460 bytes in all before, 251,801 after the swap, 273,505 after the bridge. Verdict on the trial page: keep; the owner decides after Lectern and Orangery. `npm run check`: 64 files, 571 tests, all passing but the 13 that need `::1`, as before. `npm audit` found a critical advisory for the pinned `vite` 8.3.5, there before ([todo](todos/vite-dev-server-advisory.md)). [Task 24](briefs/done/24-ui-sdk-in-place-of-base-ui-with-the-agent-bridge.md), [ui-sdk-trial.md](wiki/ui-sdk-trial.md).

## [2026-12-18] done | Task 23: avatars on the message box

Each session in the page's feed, up to 12 (the most urgent first past that), gets a pixel character from brief 21's art on a 48 px strip between the terminal and the message box, whose top edge is the floor (the page's bottom when the box is hidden). A hash of the session's id picks one of three characters and four tints; its status picks the mood and mark: thinking dots while working, `!`, `?` or a key while blocked, a check after a hop when done and unseen, `×` held when in error, sleep after 10 quiet minutes. They wander at 20 to 40 px a second, push apart, meet with a heart (each pair once a minute), let a flyer ride a walker's head, and hop when a neighbour finishes. A hover of 300 ms shows the label, title and state; a click under 4 px opens the session; a drag carries the avatar anywhere and it falls or flies back; focus never moves. One `requestAnimationFrame` loop moves them and stops while the tab is hidden; reduced motion pins them to even spots; an Avatars switch, refused to agents, hides them and gives the terminal its rows back. Deviations: flyers poke up to 18 px over the terminal, blocked faces right (no front frame), and a click on the open session's own avatar does nothing, since opening it again lost the keys typed next. Twelve avatars took 0.5 ms a frame at the 95th percentile; the JS grew 7,839 bytes gzipped. `npm run check`: 72 files, 611 tests, all passing but the 13 that need `::1`, as before; `corpus/verify/23-avatars/browser-check.mjs` passed 14 of 14 in Chromium against the real Rex. [Task 23](briefs/done/23-avatars-on-the-message-box.md), [avatars.md](wiki/avatars.md).

## [2026-12-20] todo | Tasks 26-29 filed from the backlog grill

Four todos promoted on 2026-12-20, in number order: [26](briefs/done/26-security-update-vite-8-4-4.md) moves `vite` to 8.4.4 for GHSA-p4f5-76q4-ffq7 (critical, still reported that day); [27](briefs/done/27-a-large-paste-is-refused-not-the-socket.md) refuses a paste over the socket's limits with the message box's helper, moved to a shared place (rejected: splitting, which would hand a bracketed-paste program several pastes); [28](briefs/done/28-the-page-counts-an-emoji-two-cells-wide.md) loads `@xterm/addon-unicode11` 0.9.0, released with xterm 6.0.0; [29](briefs/done/29-spike-kitty-pictures-in-the-page.md) is the Kitty pictures spike, four renderers on the same program, run now on the owner's call (rejected: park it until asked, drop it). The spike covers pictures sent as bytes; pictures sent as a path wait for the owner in a build brief.

## [2026-12-20] maintenance | The alternate screen's snapshot cost at 1000x1000 is dropped

With history full the cost runs about 27 to 38 ms per million cells, so a 4K pane comes to about 85 to 110 ms and only sizes near the 1000x1000 cap pass the 150 ms target. The todo is marked dropped with the numbers; [streams-and-mirror.md](wiki/streams-and-mirror.md) says so.

## [2026-12-21] done | Task 26: Vite 8.4.4

`vite` moves from 8.3.5 to 8.4.4, pinned exactly, for GHSA-p4f5-76q4-ffq7 (critical, a dev server reachable over the network); `npm audit` reports 0 and `npm ci --ignore-scripts` passes. rolldown came along (1.3.4 to 1.5.1) and the JS is 2,104 bytes gzipped smaller in all (281,343 to 279,239). The dev server served the page and a test session drew and took typing. `npm run check`: 72 files, 611 tests, as before, all passing. Owner step: `npm run service:update`, since the built page changed. [Task 26](briefs/done/26-security-update-vite-8-4-4.md), [ui-sdk-trial.md](wiki/ui-sdk-trial.md).

## [2026-12-21] done | Task 27: a large paste is refused

A paste into the terminal over 32 KiB of UTF-8, or whose JSON message passes 64 KiB once escaped, is no longer sent (it closed the viewer socket for good): the terminal's notice line says "Not sent: the text is 40.0 KiB, and Oriel sends at most 32 KiB at once.", and nothing is claimed or scrolled. `refusal()` moved from the message box to `web/src/lib/limits.ts` and both use it; not split, since a bracketed-paste program would get several pastes. Browser check on the built server: notice shown, typing works, the socket stays open, 1 KiB arrives; with the fix off the socket closed. `npm run check`: 72 files, 614 tests (611 before). Owner step: `npm run service:update`. [Task 27](briefs/done/27-a-large-paste-is-refused-not-the-socket.md), [terminal.md](wiki/terminal.md).

## [2026-12-21] done | Task 28: the page counts an emoji two cells wide

The page loads `@xterm/addon-unicode11` 0.9.0 (pinned exactly) and activates Unicode 11 widths, so an emoji takes two cells as in Rex, and CJK, a combining mark and the check mark keep the cells Rex gives them. Measured in Chromium against `rex capture` by wrapping 200 copies of each string. Still off: skin-tone and ZWJ sequences (Ghostty draws one glyph, Unicode 11 counts the pieces), which need the graphemes addon, still experimental; the skin-tone one was right before only by accident. The terminal's chunk is 8.7 KB gzipped larger. The readline check with arrow keys was not run. `npm run check`: 73 files, 617 tests (614 before). Owner step: `npm run service:update`. [Task 28](briefs/done/28-the-page-counts-an-emoji-two-cells-wide.md), [terminal-features.md](wiki/terminal-features.md).

## [2026-12-21] verify | Tasks 25, 27 and 28 on the test container

`npm run test:up` built the image from 4b3a8c8 (300 MB). It carries `server/vendor/ghostty-vt/` (the wasm, its
`.minisig`, the manifest, the licence), and the server logs "libghostty-vt 1.1.1-dev+5d1dc62, checked against its
manifest" before it listens; `/api/health` reports Rex ready. In Chromium against it, in `oriel-test-` sessions: a 40 KiB
paste showed the notice, sent nothing and left the socket open, typing still worked and a 1 KiB paste arrived (8 of 8);
the width table of [terminal-features.md](wiki/terminal-features.md) came out the same as Task 28's; a readline line
with an emoji, edited with the arrow keys, matched `rex capture`. These were the checks Tasks 25, 27 and 28 left for the
container. [Task 25](briefs/done/25-the-mirror-is-libghostty.md), [Task 27](briefs/done/27-a-large-paste-is-refused-not-the-socket.md),
[Task 28](briefs/done/28-the-page-counts-an-emoji-two-cells-wide.md).

## [2026-12-21] done | Task 29: Kitty pictures in the page, a spike

Brief 19's picture program ran on today's page and four candidates on the test container. libghostty-vt was built from source with Kitty graphics on: Zig 0.17.0, Ghostty `5d1dc62`, three one-line patches, wasm sha256 `556ba618…`. It lists the picture's placements, keeps brief 19's exact pixels and follows the stream with Rex's rows. wterm 0.6.1 with `@wterm/ghostty`, a canvas of our own over that wasm, and xterm.js with a picture layer of our own each drew the picture with Rex's rows at 80x24 and 250x60. Only our own drew Unicode placeholders. ghostty-web 0.4.0 and next.33 drew none. Every picture went 300 ms later at the mirror's re-seed. Gzipped, against today's terminal at 126,947 bytes: wterm 252,661, ghostty-web 184,838 and 461,081, our own 531,246, xterm.js with the layer 92,012, the layer about 1.5 KB. 1 and 5 MiB of base64 reached the page in 25 and 90 frames; the viewer socket's 64 KiB cap is inbound only. Verdict: build xterm.js with the layer, and move the mirror to the Kitty-on wasm so the re-seed goes and later viewers get pictures. The build is a todo, [kitty-pictures-in-the-page.md](todos/kitty-pictures-in-the-page.md). It waits on two owner calls in [open-questions.md](wiki/open-questions.md): pictures sent as a path, and the self-built wasm in place of the signed prebuilt one. The page check's first runs could read the previous run's screen; each run now reads from a tag of its own, and the candidates ran again. [Task 29](briefs/done/29-spike-kitty-pictures-in-the-page.md), [spike-kitty-pictures.md](wiki/spike-kitty-pictures.md).

## [2026-12-22] todo | Tasks 30 to 32 filed: from the owner's answers of the same day

The owner answered the open questions and approved writing this down. Nothing was built.

- [Task 30](briefs/done/30-the-servers-copy-keeps-pictures.md), The server's copy of a terminal keeps its pictures:
  the mirror moves to our own build of Ghostty with pictures on, so a viewer that joins later can get them.
- [Task 31](briefs/done/31-the-page-draws-pictures.md), The page draws the pictures a program shows: pictures sent by
  a program appear in the terminal, and are still there after a reload.
- [Task 32](briefs/superseded/32-ask-before-showing-a-picture-from-a-file.md), Ask before showing a picture from a file: a
  picture named by its path waits behind a Show button.

## [2026-12-22] done | Task 30: the server's copy of a terminal keeps its pictures

The mirror runs a libghostty-vt built here from Ghostty's source with Kitty graphics on, in place of the ready-made, signed one (a revisit in [decisions.md](wiki/decisions.md)); two clean builds gave the spike's sha256, `556ba618…`. A snapshot carries each picture and each place it is shown, those scrolled into the history included, up to 16 MiB a screen. The redraw from Rex's text after a picture is gone: a picture the copy refuses starts the stream over for Rex's snapshot, at most twice a minute and 5 s apart, and a viewer that followed the stream gets one snapshot after a picture until the page draws them. Found on the way: Rex 1.0.1 streams a picture named by a path as plain data, so Oriel can't tell it apart, and task 32 needs an answer before it is built ([open-questions.md](wiki/open-questions.md)). Ten terminals with no pictures take 155.7 MB, 150.7 before. `npm run check`: 74 files, 641 tests (617 before); `npm run test:rex`: 17 (13 before). Owner step: `npm run service:update`. [Task 30](briefs/done/30-the-servers-copy-keeps-pictures.md), [streams-and-mirror.md](wiki/streams-and-mirror.md).

## [2026-12-22] done | Task 31: the page draws the pictures a program shows

A layer of our own over xterm.js draws Kitty pictures on a canvas, moves the cursor past them as Ghostty does, and keeps them after a reload and in a second tab; the server's wasm is the judge in its tests. The snapshot the server sent after every picture is gone, and messages carry Rex's cell size where it isn't 8x16. The terminal's chunk grew by 4,999 bytes gzipped (126,947 to 131,946). Rex sends a picture from a file on like any other, so those show with no question: task 32 can't be built as written and waits for an answer ([open-questions.md](wiki/open-questions.md)). [Task 31](briefs/done/31-the-page-draws-pictures.md), [terminal.md](wiki/terminal.md).

## [2026-12-22] maintenance | Task 32 is dropped: a picture from a file shows without a question

Rex reads the file itself and streams the picture on as plain data, so Oriel can't tell it from any other and can't ask only for those. The owner agreed that they show ([decisions.md](wiki/decisions.md)); [Task 32](briefs/superseded/32-ask-before-showing-a-picture-from-a-file.md) moved to `superseded/`. `npm run service:update` waits on nothing now.

## [2026-12-23] todo | Tasks 33 to 35 filed: the third improvements sweep

This repo was read and run on made-up data, and each finding was checked again in the code before it became a brief.
Nothing was built.

- [Task 33](briefs/done/33-what-you-put-into-the-terminal-arrives-as-you-meant-it.md), What you put into the terminal
  arrives as you meant it: a paste from a Windows program keeps a command in one piece, emoji and dictated text reach
  the program, and a program knows it has the focus from the start.
- [Task 34](briefs/done/34-the-message-box-stays-open-for-claude-and-keeps-your-text.md), The message box stays open
  for Claude and keeps your text: the message box stays usable while a program that reports its status fills the
  screen, and a click on the open session no longer empties it.
- [Task 35](briefs/done/35-the-page-says-why-a-terminal-wont-come-back.md), The page says why a terminal won't come
  back: a terminal whose session is gone says so and stops, and a page whose sign-in ended shows the sign-in screen.

## 2026-12-24

- Brief 33 done: a paste from Windows keeps a command in one piece, emoji and dictated text reach the program, and a program knows it has the focus from the start ([done](briefs/done/33-what-you-put-into-the-terminal-arrives-as-you-meant-it.md)).

- Brief 34 done: the message box stays open while a program that reports its status fills the screen, and a click on the open session keeps its text ([done](briefs/done/34-the-message-box-stays-open-for-claude-and-keeps-your-text.md)).

- Brief 35 done: a terminal whose session is gone says so and stops, and a page whose sign-in ended shows the sign-in screen ([done](briefs/done/35-the-page-says-why-a-terminal-wont-come-back.md)).
- Briefs 33 and 34 were walked afterwards in headless Chromium against the real Rex, from a scratch copy on its own port and a session made for it: inserted text arrived once, a paste had plain line ends, a reopened session said its focus, and a click on the open session kept the terminal and the box's text.

- Todo filed: what the builder of briefs 33 to 35 saw and left, and what those briefs did not try ([todo](todos/what-the-typing-briefs-left.md)).

## [2026-12-24] todo | Tasks 36 to 39 filed: the open todos become briefs

The owner had the Backlog's open todos read on 2026-12-24 and asked for every item to be built, with two rules: stored
data stays as it is, and a person sees no difference without an approved drawing. Each item was checked again in the
code before it became a brief. Nothing was built.

- [Task 36](briefs/done/36-a-long-dictation-is-refused-like-a-paste.md), A long dictation is refused like a paste:
  dictated or composed text over the limit is refused with the paste's sentence, and the terminal stays connected.
- [Task 37](briefs/done/37-a-closed-page-gives-the-focus-back.md), A closed page gives the focus back: when the page
  that had the focus goes away, Rex is told that the terminal has lost it.
- [Task 38](briefs/done/38-a-session-without-a-block-says-so-on-a-click.md), waits for its drawing, A session
  without a block says so on a click: a click on the open session says when the session has no block to show, and the
  terminal stays.
- [Task 39](briefs/done/39-the-focus-check-is-tested-in-both-halves.md), The focus check is tested in both halves: a
  test holds that only the terminal's own textarea counts as its focus.

- Brief 36 done: composed and dictated text over the limit is refused with the paste's sentence, and the terminal stays connected ([done](briefs/done/36-a-long-dictation-is-refused-like-a-paste.md)).

## 2026-12-25

- Brief 37 done: when the page that had the focus goes away, Rex is told that the terminal has lost it, so after a reload the program hears `out`, then `in` ([done](briefs/done/37-a-closed-page-gives-the-focus-back.md)).

- Brief 39 done: a test holds that only the terminal's own text field counts as its focus, so both halves of the check are tested ([done](briefs/done/39-the-focus-check-is-tested-in-both-halves.md)).

## [2026-12-25] unblocked | Task 38: the owner's yes to the drawing

[Task 38](briefs/done/38-a-session-without-a-block-says-so-on-a-click.md) is free to build. The pictures and their
README are in `design/38-a-session-without-a-block-says-so-on-a-click/`. Moved from `blocked/` to `todo/`.

- Brief 38 done: a click on the open session says "This session has no block to show." for ten seconds when Rex has none, and the terminal and the message box's text stay ([done](briefs/done/38-a-session-without-a-block-says-so-on-a-click.md)).

## [2026-12-29] decision | The page follows the Rex app as the owner uses it

The owner asked for "the oriel web app to be similar to the rex win app". This revisits the decision of 2026-12-06 to
follow Rex for Mac: no sidebar, the session and its tabs in a top bar, a header on each pane, and a session that
stands for a folder. [decisions.md](wiki/decisions.md) has the entry and what was rejected.

## [2026-12-29] todo | Tasks 40 to 46 filed: the page beside the Rex app for Windows

Researched in [rex-app-layout-2026-12.md](wiki/rex-app-layout-2026-12.md): what the app shows, what Oriel has of it,
which Rex calls are missing, and three places where the session-panel mod's pane may draw wrong. Nothing was built.

- [Task 40](briefs/done/40-the-page-is-told-a-sessions-tabs-and-panes.md): the feed carries each session's windows
  and layers. Nothing to see.
- [Task 41](briefs/done/41-oriel-can-open-close-rename-choose-and-split.md): eight calls for tabs and panes, and a
  tab chosen in Oriel switches no other client's tab.
- [Task 42](briefs/done/42-a-session-has-a-folder.md): Oriel's own list of folders, and a session per folder.
- [Task 43](briefs/blocked/43-the-top-bar-holds-the-session-and-its-tabs.md) and
  [task 44](briefs/blocked/44-panes-side-by-side-each-with-its-header.md) wait for the owner's yes to their drawings.
- [Task 45](briefs/todo/45-the-session-panel-pane-draws-right-in-oriel.md): a stand-in program tries the panel's
  glyphs, mouse and picture tiles, and what is off is repaired.
- [Task 46](briefs/blocked/46-a-figure-from-the-sprites-library-on-the-strip.md) waits for a drawing too, and may
  well end as a no.

- Brief 40 done: the events feed carries each session's windows with their titles and their splits, and the page keeps them; nothing draws them yet ([done](briefs/done/40-the-page-is-told-a-sessions-tabs-and-panes.md)).

- Brief 41 done: the server opens, closes, renames, chooses and splits tabs and panes, for buttons that come later. In Rex a chosen tab is chosen for every client of the session, so Oriel's choice stays in Oriel ([rex-api.md](wiki/rex-api.md), [done](briefs/done/41-oriel-can-open-close-rename-choose-and-split.md)). The status page was full: what was done until 2026-12-18 moved to [a page of its own](wiki/done-until-2026-12-18.md).

## [2026-12-29] todo | What tasks 40 and 41 left, as one card

Six small things the builders of tasks 40 and 41 noticed and left are in
[what-the-tasks-of-2026-12-29-left.md](todos/what-the-tasks-of-2026-12-29-left.md). The layout research page says
what tasks 40 and 41 built and answers its first open point: a chosen tab is the session's, not a client's.

## [2026-12-30] done | Task 42: a session has a folder

Oriel has a list of folders of its own, and a session belongs to the folder whose last part is its label. A session can be made for a listed folder, and its shells, new tabs and new panes start there; nothing on the page offers it yet ([access.md](wiki/access.md#the-routes-for-folders), [done](briefs/done/42-a-session-has-a-folder.md)). The access page was full: how both loopback addresses are held and how the link is checked moved to [a page of its own](wiki/loopback-and-link-check.md).

## [2026-12-31] maintenance | mise.toml beside .nvmrc

`mise.toml` names Node 26.15.0 beside `.nvmrc`, because mise doesn't read that file by itself. `mise install` and
`nvm install` now give the same Node, and a change of the version changes both files.
