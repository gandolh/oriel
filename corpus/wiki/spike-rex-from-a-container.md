---
summary: Brief 01's spike, run 2026-12-06 against Rex 1.0.1 (API revision 31) in WSL from Docker Desktop 29.10.1. A container running as uid 1000 uses Rex's socket through a bind mount of its folder; a second stream for one block is refused (0x02), so the server fans out. The format vt redraw races the stream by 1-3 ms at ordinary rates (0-1 line off in 20 runs) and matches top and vi exactly, but under a flood with a 6.5 MB scrollback the format reply takes 209-281 ms (8,193-22,888 lines duplicated, or 1,191-1,547 lost). The recommendation is a headless xterm mirror per block, started from the format redraw, re-synced from format when output goes quiet, serialised for viewers; no Ghostty on the server. A port on 127.0.0.1, published by a container or bound by a plain process in WSL, answers from Windows, is refused on the LAN address, and is reachable from other containers.
updated: 2026-12-06
---

# Spike: Rex from a container, and the format redraw

Run 2026-12-06 against Rex 1.0.1 (`rex` .deb in WSL, API revision 31) from Docker Desktop 29.10.1, in a
stock `node:24-slim` container with `ws` 8 and `@xterm/headless` 6.0.0. Scripts and how to re-run them:
`corpus/verify/01-rex-from-a-container/`.

## 1. The socket from a container: works

`docker run --user 1000:1000 -v $XDG_RUNTIME_DIR/rex:/rex …` gives the container a working socket at
`/rex/server.sock`: `GET /llms.txt` answers 200, and the control connection gets its welcome on revision
31. Docker Desktop routes the bind mount through its own cross-distro mount
(`/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/<distro>/…`), and Rex admits the container because
it runs as the owner's uid. Mount the folder, not the socket file, so a socket made again later still
shows up.

Not tested: what Docker does at Windows login if it starts the container before the WSL distro (and so
Rex's folder) exists. Ending the distro to try it would also have ended the shell that ran the spike. The server must treat a
missing or dead socket as "Rex isn't up yet" and retry.

## 2. The format redraw against the stream

A session printing numbered lines; per run: open a stream, read up to the first nonce-marked `resize`
(the end of the snapshot), call `terminal.format` in vt form with every `extra_*`, compare. **A** applies
every live byte since the snapshot after the redraw; **B** applies only bytes that arrived after the
format reply. 20 runs each:

| Output | Snapshot | Format reply | Live bytes during the call | A: lines duplicated | B: lines lost |
| --- | --- | --- | --- | --- | --- |
| Idle shell | 1.3 KB | 1 ms | 0 | 0 | 0 |
| 200 lines/s | 11-27 KB | 1-3 ms | 0-13 B | 0-1 | 0-1 |
| Flood (no sleep), 6.5 MB scrollback | 6.7 MB | 209-281 ms, 7 parts | 2.8-5.2 MB | 8,193-22,888 | 1,191-1,547 |

At ordinary rates the race is a millisecond or two and almost never costs a line. Under a flood it is
large either way. Two facts came with it: a format reply over 1 MiB fails with `too_large`, so the
redraw must be read with `max_bytes` and `blob_read` (7 parts here), and `format` returns the whole
scrollback, with no line limit, so a raw format redraw can be megabytes.

## 3. Fidelity

The format redraw plus the following live output, written into `@xterm/headless` at Rex's size, then
compared with Rex's text format: `top -d 0.5` and `vi` matched on every row in 10 runs each, both ways.
The idle shell's two "differing" rows were the comparison's fault: Rex's text format trims empty rows.

## 4. A second stream is refused

A second `data.connect` and HELLO for the same block from the same client gets REJECT `0x02`, every time.
Oriel's server holds one stream per block and fans it out to every viewer.

## 5. The port

A container publishing `127.0.0.1:7690:7690` answered from WSL (`curl`) and from Windows
(`Invoke-WebRequest`), and refused a connection to the Windows LAN address. **A second container reached
it** at `host.docker.internal:7690` (sending that Host header). Host and Origin checks stop browsers, not
other containers, which can send any header.

The same checks against a plain Node process in WSL bound to `127.0.0.1:7691` (no container): Windows
reaches it through WSL's localhost forwarding, the LAN address is refused, and another container reaches
it through `host.docker.internal` too. Running Oriel natively changes nothing on the network, and that finding led the owner to run the stable Oriel as a systemd user service and keep Docker for test builds
([decisions.md](decisions.md)).

## Recommendation: a headless mirror, started from the format redraw

- One `@xterm/headless` terminal per open block on the server. Start it from the format redraw (paged
  with `blob_read`) when the stream's snapshot ends, then write every live byte into it.
- A viewer that joins gets the mirror serialised (`@xterm/addon-serialize`, a bounded history), then the
  live bytes, in order, from the same process. No race for late viewers.
- Heal the start race: when a block's output has been quiet for a moment after a (re)start or a resize,
  compare the mirror's screen with `format` text and redraw from `format` if they differ. Rex's resize
  messages also re-sync, since reflow differs between emulators.
- The libghostty wasm route stays the fallback if real use shows drawing errors the re-sync can't heal.
  It would remove the race, at the cost of building Ghostty with Zig and binding its C API.
