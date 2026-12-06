---
summary: Questions still open for Oriel on 2026-12-06, each with who or what settles it. Whether the page needs a sign-in at all on localhost (research running, the owner's call); how a viewer gets the first screen (terminal.format vt redraw versus a libghostty wasm mirror; the spike measures the race); which browser terminal to use (xterm.js or Ghostty's wasm in wterm); whether a Docker Desktop container can use the Rex socket in WSL (the spike).
updated: 2026-12-06
---

# Open questions

## Does the page need a sign-in?

Oriel is published on `127.0.0.1` only and checks Host and Origin on every WebSocket upgrade, which
stops other websites (cross-site WebSocket hijacking, DNS rebinding). A token would also stop programs
on the machine that are not the owner: other Docker containers, other Windows accounts. A program
running as the owner can reach Rex directly anyway. Research into what comparable local tools do
(Jupyter, VS Code's `serve-web`, code-server, ttyd) was running on 2026-12-06; the owner decides.

## How does a viewer get the first screen?

Rex starts each stream with a Ghostty snapshot that only libghostty can decode
([rex-api.md](rex-api.md)). Two ways: skip it and redraw from `terminal.format` in vt form, then pass
the live output on (no Ghostty on the server; a race between the stream and the format reply), or
build libghostty-vt to wasm once with Zig and decode the snapshot in Node (exact; a vendored wasm and a
binding to its C API). The spike (brief 01) measures the race; the second way is the fallback.

## Which browser terminal?

xterm.js (VS Code, Jupyter, ttyd use it) or wterm, a DOM terminal over Ghostty's wasm build (upstream's
choice on phones, for text selection). Settled by the research and the spike.

## Can a Docker Desktop container use the Rex socket in WSL?

Docker Desktop runs containers in its own WSL distro. Whether a bind mount of `/run/user/<uid>/rex`
from the owner's distro gives the container a working socket, and whether Rex admits it (same uid),
is the spike's first check.
