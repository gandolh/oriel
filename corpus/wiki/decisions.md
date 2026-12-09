---
summary: Locked calls for Oriel, settled on 2026-12-06 and 2026-12-09, each with what was rejected and why. Rex runs inside WSL, so Oriel is pure TypeScript on Node with no Rust, because Rex for Windows needs a pipe flag Node cannot set. The page follows Rex for Mac's layout with Rexia's theme picker and tab position. The stable Oriel runs as a systemd user service in WSL on 127.0.0.1:7690, and test builds run as Docker containers on 7691 (revisited after the spike). There is no Ghostty on the server, only a headless xterm mirror seeded from Rex's vt redraw. The name is Oriel, with a sprite-gen pixel-draw logo. Sign-in began as a token link and a cookie under oriel.localhost, and was revisited the same day as a one-time link code, a per-origin key beside the cookie and both loopback addresses, because the cookie reached other local servers. The browser draws terminals with xterm.js, and Rex's client.key encodes the keys. On 2026-12-09 the owner chose a browser tab as the main way to open Oriel, so its own keys sit behind a Ctrl+B prefix and copy and paste follow Windows Terminal. Read before proposing to change any of these.
updated: 2026-12-09
---

# Decisions

Each entry passed three tests: hard to reverse, surprising without context, and a real
trade-off. Changing one needs an explicit revisit and a [log.md](../log.md) entry. Most were
settled by the owner in a grill on 2026-12-06; the facts behind them are in
[rex-api.md](rex-api.md), [upstream.md](upstream.md) and the spike's page.

## Rex runs inside WSL, and Oriel is pure TypeScript on Node
_2026-12-06_. Oriel talks to the Linux Rex server in WSL over its unix socket. Rejected: Rex
Server for Windows, which the owner had installed first. It admits only clients that open its
named pipe with `SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION`; Node's pipe client cannot set
that flag (tried: Rex answers 403 "connection was not classified by its listener"), so Windows
would have needed a small Rust helper or a PowerShell relay per connection. Rust was the owner's
fallback language "only if really needed"; with Rex in WSL it is not needed anywhere. Rex's
terminals are Linux shells as a result.

## The page follows Rex for Mac's layout
_2026-12-06_. A sidebar of sessions with working / waiting / done status, tabs on top, split panes
with headers, a session picker and Rex's colours, plus Rexia's theme picker and tab-position
setting. The owner asked for the "official Rex Linux app"; none exists (Superlogical lists it as
coming soon, and the Linux package is server and CLI only), so the official Mac app is the model.
Rejected: Rexia's full theming system (a corner-radius dial, separate chrome and terminal themes),
and porting upstream rweb's desktop view as it is. Upstream's view was built to match Rex, so it
is a head start, not the target.

## Stable on a systemd user service, test builds in Docker
_2026-12-06, revisited the same day after brief 01's spike_. The stable Oriel the owner uses every day
is a systemd user unit in WSL next to Rex's own, started after `rex.socket`, on `127.0.0.1:7690`. The owner's systemd user manager has lingering enabled and Docker Desktop boots the WSL distro at Windows login, so it comes up at
login. A build under test runs as a Docker container on `127.0.0.1:7691`, mounting Rex's socket folder
as the owner's uid, so it can be tried next to the stable one and thrown away (the owner's call).
Rejected: Docker for the stable one too (the first answer). The spike showed a container works, but it
limits nothing (the shells run inside Rex, not in Oriel) and its isolation protects little (Oriel's job
is shell access to Rex), while each update needs an image build and the container can start before the
distro. Also rejected: Windows-native Node, which cannot reach a unix socket inside WSL2.

## No Ghostty on the server: a headless xterm mirror seeded from Rex's vt redraw
_2026-12-06, from brief 01's spike_. Each open block gets an `@xterm/headless` terminal, started from
`terminal.format` in vt form when the stream's snapshot ends, fed every live byte after it, serialised
for viewers that join, and re-synced from `format` when output goes quiet. Rejected: decoding Rex's
Ghostty snapshot with libghostty-vt built to wasm (upstream's route, done natively in Zig), which is
exact but needs Zig to build and a binding to its C API. The redraw's race with the stream measured 1-3
ms at ordinary rates and matched `top` and `vi` exactly; floods are what the re-sync is for
([spike-rex-from-a-container.md](spike-rex-from-a-container.md)). Wasm stays the fallback.

## The name Oriel, and a pixel-drawn logo
_2026-12-06_. An oriel is a window built out from a wall: a window onto Rex. The name follows the
owner's other apps (Postern, Wicket, Atrium, Gatehouse). The mark is a 32 px oriel window with an
amber `>_` pane, drawn by sprite-gen's `pixel-draw` (candidate c2 of three, the owner's pick); its
grid is in `design/logo/`. Rejected: keeping upstream's name and logo, and waiting for a Codex or
Grok login so sprite-gen's image modes could draw a full-resolution mark.

## A token link, then a cookie, under Oriel's own name
_2026-12-06, the owner's call after research; the address and the fragment refined the same day before
any of it was built_. Oriel makes a random secret once and keeps it in a file only the owner can read,
outside the release. `npm run link` prints `http://oriel.localhost:<port>/#token=…`; the page sends the token to `POST /api/session`, which sets a long-lived host-only HttpOnly, SameSite=Strict cookie, and the page drops the token from the address. Every
API request and WebSocket upgrade checks the cookie, and the Host and Origin checks stay. The reason:
other Docker containers on the machine reach a 127.0.0.1 port through `host.docker.internal` and can
send any header (brief 01), and only a secret tells them from the owner's browser. VS Code's
`serve-web`, Jupyter, code-server and Zellij's web client all do the same on localhost.

The name `oriel.localhost` keeps the cookie from every other local server: cookies are not separated by
port, so on `127.0.0.1` a container's web UI opened in the same browser would receive it.

The token goes in the fragment because a browser never sends one to a server, so it can't reach a log or a
Referer.

Rejected: no sign-in (Host and Origin only stop web pages; ttyd's 2017 bypass and the Model Context Protocol (MCP) Inspector CVE were both a web page or a peer reaching an unguarded local terminal), a password form
(more to type for the same protection), a new token on every start (more sign-ins, no gain), the token in the query (servers write the query into their logs), and a cookie on `127.0.0.1` (shared with every local server).
_Revisited on 2026-12-06 after the security review: the name does not keep the cookie from other local
servers. See the next entry._

## A one-time link code, a per-origin key, both loopback addresses
_2026-12-06, a revisit of the entry above after that day's security review; the controller's call, since the
owner's flow stays the same_. The review showed that the name `oriel.localhost` doesn't keep the cookie from
other local servers: cookies ignore ports, so a server the browser opens as `oriel.localhost:<its port>`
receives `oriel_<Oriel's port>` and can replay it, before and after sign-out. Chromium also tries `::1`
before `127.0.0.1` for a `*.localhost` name, so a listener on `[::1]` with Oriel's port gets the page and the
link. So the link carries a code signed with the secret that works once and for 5 minutes, never the secret;
the exchange answers a key the page keeps in `localStorage`, which browsers keep apart by port; every API
request needs the key and the cookie together; Oriel binds `::1` as well as `127.0.0.1` and won't start
without both; and `npm run link` asks whoever answers on the port to prove it holds the secret before it
prints a link. Rejected: a random session per sign-in stored on the server (sign-out could revoke it, but
the store has to outlive restarts or every `service:update` signs the owner out, and it doesn't stop the
leak), the key without the cookie (any script running in the page could read it), and the secret in the
link (it stays in the browser's History and reaches whoever holds the port).

## xterm.js in the browser
_2026-12-06, from the research_. The page draws terminals with xterm.js 6 (WebGL, falling back to the
DOM), the emulator VS Code, JupyterLab and ttyd use, and the same parser as the server's `@xterm/headless` mirror. Keys don't go through it: Rex's
`client.key` takes the physical key, modifiers and text and encodes them in its own terminal, so
xterm.js's missing Kitty keyboard protocol doesn't matter, and its own key bytes and query replies
are never sent to Rex as typing. Rejected: wterm (upstream's choice on phones for native text
selection; still labelled a Vercel Labs experiment, revisit when it isn't) and ghostty-web (a canvas
over Ghostty's parser, far fewer users).

## A browser tab, and Oriel's own keys behind a Ctrl+B prefix
_2026-12-09, the owner's call in a grill_. The owner opens Oriel in a normal browser tab, not an installed app
window. Chrome and Edge keep Ctrl+W, Ctrl+T and Ctrl+N in a tab and never pass them to the page (an installed
window passes some, by community reports, not documentation), so bash's Ctrl+W never reaches the shell, and
Oriel asks before a tab with live terminals closes. Oriel's own shortcuts (new tab, splits, closing, moving
between panes) are therefore a tmux-style prefix, Ctrl+B then one key, declared as Oriel's layer in Rex's
keymap so the owner's Rex configuration file can override it; Ctrl+B pressed twice reaches the shell. Copy and
paste follow Windows Terminal: Ctrl+C copies when text is selected and interrupts otherwise, Ctrl+V pastes, and
Ctrl+Shift+C and Ctrl+Shift+V work too. Rejected: the installed app window as the main way (it moves the
manifest earlier and still loses Ctrl+N), Rex for Mac's Cmd keys (a Windows browser has none), Ctrl+Shift or
Alt+Shift chords (the browser keeps many of them in a tab, and Alt is the shell's Meta), and no default keys.
