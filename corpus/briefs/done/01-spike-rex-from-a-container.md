# 01 — Spike: reach Rex from a container, and measure the format redraw

## Context

Oriel runs as a Docker Desktop container and talks to the Rex server in WSL over its unix socket
([decisions.md](../../wiki/decisions.md)). Two things the whole design rests on are unproven
([open-questions.md](../../wiki/open-questions.md)):

1. Whether a container started by Docker Desktop can use Rex's socket in the owner's WSL distro, and
   whether Rex admits it.
2. Whether a viewer's first screen can come from `com.superlogical.terminal.format` in vt form instead of
   decoding the stream's Ghostty snapshot, and how bad the race between the stream and the format reply
   is ([rex-api.md](../../wiki/rex-api.md)).

This is a spike: throwaway scripts, real measurements, a wiki page. No product code.

## Files you OWN

- `corpus/verify/01-rex-from-a-container/` (scripts and a README saying how to re-run them; no captured
  terminal output that holds real data)
- `corpus/wiki/spike-rex-from-a-container.md` (new)
- `corpus/wiki/open-questions.md`, `corpus/wiki/rex-api.md` (fold the answers in)

## Files you must NOT touch

- `src/`, `build.zig`, `tools/`, `docs/` (upstream reference)
- Any Rex session the spike didn't create; Rex's config, service or listeners. Never restart Rex.

## What to do

1. **The socket from a container.** With a stock `node:24-slim` image (`docker run`, no image build), as
   `--user 1000:1000`, bind-mount Rex's socket folder (`$XDG_RUNTIME_DIR/rex`) and, from a small script
   using the `ws` package (installed in a scratch folder outside the repo, or in the container), fetch
   `GET /llms.txt` and open the control connection (hello, welcome). Record whether the mount works from
   Docker Desktop, whether Rex admits the container, and how `rex client list` names the client. If the
   folder mount fails, try mounting the socket file, then record what works.
2. **The stream and the format redraw.** Create a throwaway session labelled `oriel-test-<n>` whose program
   prints numbered lines steadily. Attach (`session.attach`), get a ticket (`data.connect`), HELLO, read
   until the first nonce-marked `resize` (that ends the snapshot), then call `terminal.format` with
   `format: "vt"` and every `extra_*`. Using the numbered lines, count lines the format reply already holds
   that the live stream delivers again (duplicates), and lines neither has (gaps). Run it 20 times idle and
   20 times while printing; record the time from WELCOME to the format reply.
3. **Fidelity.** Feed the format vt reply plus the following live output into `@xterm/headless`; after a
   pause, compare its screen with `terminal.format` in text form. Do it for a shell and for a full-screen
   program (`top` or `vi`).
4. **Second stream.** Show that a second `data.connect` + HELLO for the same block from the same client is
   refused (REJECT `0x02`), so the server must fan one stream out.
5. **The port.** In the container, serve a page on a port published as `127.0.0.1:7690:7690`. Load it from
   Windows (`powershell.exe Invoke-WebRequest`) and from WSL. Then, from a second container, try
   `host.docker.internal:7690`, and record whether another container can reach it (this feeds the sign-in
   question).
6. Close every `oriel-test-` session the spike made.

## Acceptance

- `corpus/wiki/spike-rex-from-a-container.md` records each step's commands, numbers and verdict, with Rex's
  version and API revision.
- It recommends the first-screen route: the format redraw (with how to close or live with the race, and
  how late viewers get a screen) or the libghostty wasm fallback, with the reason.
- `open-questions.md` drops what the spike settled; `rex-api.md` gains any new fact; `log.md` has an entry.
- `rex ls` shows no `oriel-test-` session left.

## Outcome (2026-12-06)

Done as specified, by the controller, against Rex 1.0.1 (API revision 31) and Docker Desktop 29.10.1.
All five steps ran; results and the recommendation are in `corpus/wiki/spike-rex-from-a-container.md`.
The container reaches Rex through a bind mount of the socket folder; the format redraw's race is 1-3 ms
at ordinary rates and 200+ ms under a flood, so the route is a headless xterm mirror seeded from the
redraw and re-synced when quiet (now a decision). Not tested: Docker starting the container before the
WSL distro exists at login. The spike's port findings led the owner to revisit the startup decision:
the stable Oriel runs as a systemd user service (7690), test builds in Docker (7691); brief 02 was
rewritten to match. All `oriel-test-` sessions were closed.
