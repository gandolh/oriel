---
summary: What Oriel is and what its first version covers, as settled on 2026-12-06. Rex as a web app, a Node server in WSL (a systemd user service for the stable version, Docker containers for test builds), talking to the Rex server over its unix socket, serving a React page that the Windows browser opens on the same machine (installable as an app window in Chrome and Edge). The page follows Rex for Mac's layout; what upstream rweb had that Oriel drops (phone views, Tailscale, SSH, update check, packaging, native Windows, file transfer); what is left for later (other machines' Rex).
updated: 2026-12-06
---

# What Oriel is and what it does first

Oriel puts Rex in a browser tab. Rex is a terminal multiplexer by Superlogical: a server keeps
sessions of terminals running, and clients attach to them. Superlogical's own apps exist for the
Mac, Windows (alpha) and the iPhone; on Linux there are only the server and the `rex` CLI. Oriel is
the missing window: a web app for the Rex server that runs inside WSL, opened from the Windows
browser on the same machine.

It began as a fork of lexlapax/rweb 0.5.0, a Zig bridge that showed Rex sessions in a phone
browser over Tailscale. The ideas stay; the code is rewritten in TypeScript, and the scope is one
machine. See [upstream.md](upstream.md) for what came from upstream and what was dropped.

## How it runs

- Rex runs in WSL as a systemd user service and listens on its unix socket.
- The stable Oriel runs as a systemd user service next to Rex's, on `127.0.0.1:7690`. Docker
  Desktop boots the WSL distro at Windows login, so both come up at login.
- A build under test runs as a Docker container on `127.0.0.1:7691`, mounting Rex's socket folder
  as the same uid, next to the stable one.
- Rex admits Oriel because Oriel runs as the owner's user ID.
- The owner opens it in Chrome or Edge, or installs it as an app window from the web app
  manifest.

## What the first version does

The page follows Rex for Mac's layout ([decisions.md](decisions.md)):

- A sidebar of sessions, each with its status: working, waiting on you, or done.
- The session's windows as tabs on top; a window's split layout drawn live as panes with headers.
- Terminals that show what Rex has, with history, live as you type, and reconnect after a drop.
- Making, renaming and closing sessions, tabs and panes; a session picker with a filter.
- Rex's colours, plus a theme picker and a tab-position setting borrowed from Rexia (an
  unofficial Linux Rex client).

## Left out

- Upstream's phone and tablet views and their key bar, Tailscale and SSH setups, the daily update
  check, packaging, native Windows support, `rweb doctor`, the latency lab, and file transfer (the
  browser and the files are on the same machine).
- Other machines' Rex servers (Rex for Mac lists them in its sidebar): a blocked todo until the
  owner asks.
