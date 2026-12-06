---
summary: What Oriel took from upstream rweb (lexlapax/rweb 0.5.0, a Zig bridge, MIT) and how the fork was cleaned on 2026-12-06. The safety scan's findings (nothing shady; one daily call to GitHub's release API; vendored browser files identical to npm), what was removed (agent rules, repostate, hooks, packaging, release tooling, review records), the Zig bridge, browser code and notes removed on 2026-12-06 and kept in the git tag upstream-reference, and which file in that tag answers which question.
updated: 2026-12-06
---

# What Oriel took from upstream rweb

Oriel is a fork of lexlapax/rweb, taken at its 0.5.0 release (commit `4164a5e`). Upstream is a Zig
bridge that shows Rex sessions in a phone, tablet or laptop browser over Tailscale Serve or an SSH
tunnel, built on libghostty-vt. It is MIT-licensed; its copyright notice stays in `LICENSE`.

## The safety scan (2026-12-06)

The scan read every file before running anything. Nothing touches a GitHub account (no `gh`, no push, no credentials) and
the repo's git hooks were never wired in. When started, upstream rweb asks GitHub's API for
lexlapax/rweb's latest release once a day, writes its files under `~/.config/rweb` and a runtime
socket, and runs `tailscale` from fixed paths; `zig build` downloads Ghostty's source tarball. The six
vendored browser files (xterm.js, its fit addon, xterm.css, wterm.js, wterm.css, ghostty-vt.wasm)
match the published npm packages byte for byte, and rebuilding `wterm.js` with the pinned esbuild
reproduced the vendored file. The page loads nothing from outside.

## Removed in the cleanup

Commit `5720e48`: upstream's agent rules (`AGENTS.md`, `CLAUDE.md`, the `.agents` and `.claude`
skill), the `repostate` agent tool and the git hooks that called it, the private-terms check, GitHub
issue templates, packaging (Homebrew, AUR, winget), service files, release and upstream-check scripts,
the changelog, and the review, audit and feedback records.

## Kept in the `upstream-reference` tag

The Zig bridge (`src/`), its browser code (`upstream-reference:src/bridge/web/`), its notes (`docs/`), build files and
tools were deleted on 2026-12-06, on the owner's word, before brief 13 would have done it. The annotated
tag `upstream-reference` marks the last commit that has them. Read a file with
`git show upstream-reference:<path>`, list them with `git ls-tree -r --name-only upstream-reference`.

| Question | File in the tag |
| --- | --- |
| How did upstream connect to Rex, attach, open streams, reconnect? | `upstream-reference:src/rex/control.zig`, `api.zig`, `data.zig`, `ws.zig` |
| How are rex1 messages split out of a stream? | `upstream-reference:src/rex/rex1.zig`, `wire.zig` |
| How did the libghostty mirror decode and redraw? | `upstream-reference:src/rex/mirror.zig`, `upstream-reference:docs/phase0-result.md` |
| What did upstream's fake Rex server do in tests? | `upstream-reference:src/rex/fake.zig` |
| What did the browser protocol look like? | `upstream-reference:src/bridge/protocol.zig`, `upstream-reference:src/bridge/hub.zig` |
| How did the page map browser keys to Rex's `client.key`? | `upstream-reference:src/bridge/web/keys.js` |
| How did the desktop view draw split windows? | `upstream-reference:docs/split-layout.md`, `upstream-reference:src/bridge/web/app.js` |
| What were the request checks (Host, Origin, token)? | `upstream-reference:docs/architecture.md`, `upstream-reference:src/bridge/access.zig` |
| What did upstream research about Rex and other clients? | `upstream-reference:docs/rex-web-research.md`, `upstream-reference:docs/design-research.md` |

Upstream's choices that Oriel drops are listed in [overview.md](overview.md).
