---
summary: Locked calls for Oriel, settled by the owner in a grill on 2026-12-06, each with what was rejected and why. Rex runs inside WSL, so Oriel is pure TypeScript on Node with no Rust (Rex for Windows needs a pipe flag Node cannot set); the page follows Rex for Mac's layout with Rexia's theme picker and tab position; Oriel runs as a Docker container published on 127.0.0.1 only; the name Oriel and a sprite-gen pixel-draw logo. Read before proposing to change any of these.
updated: 2026-12-06
---

# Decisions

Each entry passed three tests: hard to reverse, surprising without context, and a real
trade-off. Changing one needs an explicit revisit and a [log.md](../log.md) entry. All were
settled by the owner in a grill on 2026-12-06; the facts behind them are in
[rex-api.md](rex-api.md) and [upstream.md](upstream.md).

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

## Oriel runs as a Docker container, on loopback only
_2026-12-06_. Docker Desktop starts at Windows login and restarts the container. The container
mounts Rex's socket folder, runs as the owner's uid (Rex admits clients by peer credentials) and
publishes its port on `127.0.0.1` only. Rejected: a systemd user service next to Rex's own, and
starting it by hand with `npm start`. A container ties Oriel's lifetime to Docker rather than to
WSL, so Oriel must wait for Rex instead of exiting when Rex isn't up.

## The name Oriel, and a pixel-drawn logo
_2026-12-06_. An oriel is a window built out from a wall: a window onto Rex. The name follows the
owner's other apps (Postern, Wicket, Atrium, Gatehouse). The mark is a 32 px oriel window with an
amber `>_` pane, drawn by sprite-gen's `pixel-draw` (candidate c2 of three, the owner's pick); its
grid is in `design/logo/`. Rejected: keeping upstream's name and logo, and waiting for a Codex or
Grok login so sprite-gen's image modes could draw a full-resolution mark.
