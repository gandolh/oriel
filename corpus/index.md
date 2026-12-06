# Index

The front door to Oriel's wiki and work tracker. Rules: [CLAUDE.md](CLAUDE.md). Routing:
[routing.md](routing.md). History: [log.md](log.md). Triage on the summary lines below and open at
most two or three pages.

## Wiki

<!-- BEGIN CATALOG -->

- [wiki/decisions.md](wiki/decisions.md) - Locked calls for Oriel, settled by the owner in a grill on 2026-12-06, each with what was rejected and why. Rex runs inside WSL, so Oriel is pure TypeScript on Node with no Rust (Rex for Windows needs a pipe flag Node cannot set); the page follows Rex for Mac's layout with Rexia's theme picker and tab position; Oriel runs as a Docker container published on 127.0.0.1 only; the name Oriel and a sprite-gen pixel-draw logo. Read before proposing to change any of these.
- [wiki/glossary.md](wiki/glossary.md) - Oriel's vocabulary, settled 2026-12-06 from Rex's own protocol document. Session, window (a tab in the UI), block (a pane in the UI), layout and split, client, owner, the control and data connections, the stream and its snapshot, rex1 messages, redraw, viewer, and the status words working / waiting / done, each with the words they replace. UI text uses Rex.app's words; code uses the API's.
- [wiki/open-questions.md](wiki/open-questions.md) - Questions still open for Oriel on 2026-12-06, each with who or what settles it. Whether the page needs a sign-in at all on localhost (research running, the owner's call); how a viewer gets the first screen (terminal.format vt redraw versus a libghostty wasm mirror; the spike measures the race); which browser terminal to use (xterm.js or Ghostty's wasm in wterm); whether a Docker Desktop container can use the Rex socket in WSL (the spike).
- [wiki/overview.md](wiki/overview.md) - What Oriel is and what its first version covers, as settled on 2026-12-06. Rex as a web app - a Node server in a Docker container, talking to the Rex server in WSL over its unix socket, serving a React page that the Windows browser opens on the same machine (installable as an app window in Chrome and Edge). The page follows Rex for Mac's layout; what upstream rweb had that Oriel drops (phone views, Tailscale, SSH, update check, packaging, native Windows, file transfer); what is left for later (other machines' Rex).
- [wiki/rex-api.md](wiki/rex-api.md) - What Oriel needs to know about Rex's API, read from Rex's own protocol document on 2026-12-06 (Rex 1.0.1 in WSL, API revision 31; the document is byte-identical to 0.1.0-preview.27's). Where the server listens and who it admits (unix socket, peer uid; the Windows pipe's SQOS rule), the control connection (hello, requests, events, attach), data connections (ticket, HELLO/WELCOME/REJECT, one per client per block, resume), the terminal stream (Ghostty snapshot, nonce-marked rex1 resize/theme/child_exited), and terminal.format's vt redraw as the way around decoding the snapshot.
- [wiki/status.md](wiki/status.md) - Where Oriel stands, as of 2026-12-06. The fork is cleaned and pushed, the owner was grilled (decisions recorded), the corpus is started and the logo is drawn; no TypeScript exists yet. The roadmap of briefs in order (spike, scaffold, Rex client, streams, access, page shell, terminal, splits, management, status, themes, logo, removing upstream's Zig), and which are written.
- [wiki/upstream.md](wiki/upstream.md) - What Oriel took from upstream rweb (lexlapax/rweb 0.5.0, a Zig bridge, MIT) and how the fork was cleaned on 2026-12-06. The safety scan's findings (nothing shady; one daily call to GitHub's release API; vendored browser files identical to npm), what was removed (agent rules, repostate, hooks, packaging, release tooling, review records), what stays as reference until the rewrite replaces it (src/ Zig, docs/ technical notes), and which upstream file to read for which question.

<!-- END CATALOG -->

## Work

- Where the work stands, and the roadmap: [wiki/status.md](wiki/status.md).
- Briefs: `briefs/todo/`, `briefs/done/`. Waiting on a condition: `todos/blocked/`.
