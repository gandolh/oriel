---
summary: Questions still open for Oriel on 2026-12-06, each with who or what settles it. Whether the page needs a sign-in at all on localhost (research done, the owner's call; brief 01 showed other containers can reach a 127.0.0.1 port); which browser terminal to use (xterm.js or Ghostty's wasm in wterm). The first-screen route and the container's socket access were settled by brief 01.
updated: 2026-12-06
---

# Open questions

## Does the page need a sign-in?

Oriel is published on `127.0.0.1` only and checks Host and Origin on every WebSocket upgrade, which
stops other websites (cross-site WebSocket hijacking, DNS rebinding). A token would also stop programs
on the machine that are not the owner: other Docker containers, other Windows accounts. A program
running as the owner can reach Rex directly anyway. Research into what comparable local tools do
(Jupyter, VS Code's `serve-web`, code-server, ttyd) was running on 2026-12-06; the owner decides.
Brief 01 found that other Docker containers reach a port on `127.0.0.1` through `host.docker.internal`,
whether a container publishes it or a process in WSL binds it, and can send any Host header.

## Which browser terminal?

xterm.js (VS Code, Jupyter, ttyd use it) or wterm, a DOM terminal over Ghostty's wasm build (upstream's
choice on phones, for text selection). Settled by the research and the spike.
