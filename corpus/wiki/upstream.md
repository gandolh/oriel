---
summary: What Oriel took from upstream rweb (lexlapax/rweb 0.5.0, a Zig bridge, MIT) and how the fork was cleaned on 2026-12-06. The safety scan's findings (nothing shady; one daily call to GitHub's release API; vendored browser files identical to npm), what was removed (agent rules, repostate, hooks, packaging, release tooling, review records), what stays as reference until the rewrite replaces it (src/ Zig, docs/ technical notes), and which upstream file to read for which question.
updated: 2026-12-06
---

# Upstream

Oriel is a fork of lexlapax/rweb, taken at its 0.5.0 release (commit `4164a5e`). Upstream is a Zig
bridge that shows Rex sessions in a phone, tablet or laptop browser over Tailscale Serve or an SSH
tunnel, built on libghostty-vt. It is MIT-licensed; its copyright notice stays in `LICENSE`.

## The safety scan (2026-12-06)

Read before anything was run. Nothing touches a GitHub account (no `gh`, no push, no credentials) and
the repo's git hooks were never wired in. When started, upstream rweb asks GitHub's API for
lexlapax/rweb's latest release once a day, writes its files under `~/.config/rweb` and a runtime
socket, and runs `tailscale` from fixed paths; `zig build` downloads Ghostty's source tarball. The six
vendored browser files (xterm.js, its fit addon, xterm.css, wterm.js, wterm.css, ghostty-vt.wasm)
match the published npm packages byte for byte; `wterm.js` was rebuilt with the pinned esbuild to
check it. The page loads nothing from outside.

## Removed in the cleanup

Commit `5720e48`: upstream's agent rules (`AGENTS.md`, `CLAUDE.md`, the `.agents` and `.claude`
skill), the `repostate` agent tool and the git hooks that called it, the private-terms check, GitHub
issue templates, packaging (Homebrew, AUR, winget), service files, release and upstream-check scripts,
the changelog, and the review, audit and feedback records.

## Kept as reference, until replaced

| Question | Read |
| --- | --- |
| How did upstream connect to Rex, attach, open streams, reconnect? | `src/rex/control.zig`, `api.zig`, `data.zig`, `ws.zig` |
| How are rex1 messages split out of a stream? | `src/rex/rex1.zig`, `wire.zig` |
| How did the libghostty mirror decode and redraw? | `src/rex/mirror.zig`, `docs/phase0-result.md` |
| What did upstream's fake Rex server do in tests? | `src/rex/fake.zig` |
| What did the browser protocol look like? | `src/bridge/protocol.zig`, `src/bridge/hub.zig` |
| How did the desktop view draw split windows? | `docs/split-layout.md`, `src/bridge/web/app.js` |
| What were the request checks (Host, Origin, token)? | `docs/architecture.md`, `src/bridge/access.zig` |
| What did upstream research about Rex and other clients? | `docs/rex-web-research.md`, `docs/design-research.md` |

Upstream's choices that Oriel drops are listed in [overview.md](overview.md). The last brief of the
rewrite deletes `src/`, `build.zig`, `tools/` and `docs/`, after folding anything still useful into
this wiki.
