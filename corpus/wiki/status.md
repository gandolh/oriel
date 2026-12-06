---
summary: Where Oriel stands, as of 2026-12-06. The fork is cleaned and pushed, the owner was grilled (decisions recorded), the corpus is started and the logo is drawn and the TypeScript scaffold stands (health route and page only, no Rex code yet). The roadmap of briefs in order (spike, scaffold, Rex client, streams, access, page shell, terminal, splits, management, status, themes, logo, removing upstream's Zig), and which are written.
updated: 2026-12-06
---

# Status

## Done

- 2026-12-06: fork of lexlapax/rweb cleaned of upstream's agent rules and release tooling, after a safety
  scan ([upstream.md](upstream.md)). GitHub repo renamed to Oriel.
- 2026-12-06: grill with the owner; [decisions.md](decisions.md), [glossary.md](glossary.md).
- 2026-12-06: scaffold built (brief 02): workspaces, house-style harness, Fastify health route, the page with a
  theme switch, the systemd service script and the Docker test container ([architecture.md](architecture.md)).
- 2026-12-06: logo mark drawn with sprite-gen `pixel-draw`, candidate c2 picked by the owner
  (`design/logo/`).

## Roadmap

Briefs are written one or two ahead, so each starts from what the one before it found. Run in order.

| # | Brief | Written |
| --- | --- | --- |
| 01 | Spike: reach Rex from a container, measure the format redraw against the stream | done |
| 02 | Scaffold: workspaces, house style, Fastify, Vite + React + Base UI + Tailwind, systemd service, test container | done |
| 03 | Rex client: control connection, calls, events, reconnect, data streams, rex1 splitting | later |
| 04 | Streams to viewers: first screen, fan-out, resize, typing, the browser protocol | later |
| 05 | Access: Host and Origin checks, and the sign-in if the owner wants one | later |
| 06 | Page shell: Rex for Mac's layout, sessions sidebar, tabs, web app manifest | later |
| 07 | Terminal view: the browser terminal, redraw, live output, keys and paste | later |
| 08 | Split panes: a window's layout drawn live, focus, borders | later |
| 09 | Managing sessions, tabs and panes; the session picker | later |
| 10 | Status: working / waiting / done on sessions and tabs | later |
| 11 | Themes: Rex's colours, theme picker, tab position | later |
| 12 | Logo and icons from the pixel grid | later |
| 13 | Remove upstream's Zig and docs; README for Oriel | later |

## Waiting on the owner

- Whether the page needs a sign-in ([open-questions.md](open-questions.md)).
