# Log

## [2026-12-06] maintenance | Fork cleaned
Safety scan of upstream rweb 0.5.0 found nothing shady (one daily call to GitHub's release API;
vendored browser files identical to npm). Removed upstream's agent rules, repostate, hooks,
packaging, release tooling and review records (commit 5720e48). See wiki/upstream.md.

## [2026-12-06] decision | Grill with the owner
Rex runs inside WSL, so Oriel is pure TypeScript on Node (Rex for Windows needs a pipe flag Node
can't set). The page follows Rex for Mac's layout with Rexia's theme picker and tab position.
Oriel runs as a Docker container on 127.0.0.1. Named Oriel; logo by sprite-gen pixel-draw (c2).
Other machines' Rex left for later. See wiki/decisions.md.

## [2026-12-06] maintenance | Corpus started
Spine pages, the Rex API notes, the upstream page, the roadmap; briefs 01 and 02 written.

## [2026-12-06] done | Brief 01 — spike: Rex from a container, the format redraw
A Docker Desktop container as uid 1000 uses Rex's socket through a folder bind mount. The format
vt redraw races the stream by 1-3 ms at ordinary rates and matches top and vi exactly; a flood
makes the race 200+ ms. One stream per block per client (REJECT 0x02). A 127.0.0.1 port is
reachable from other containers. See wiki/spike-rex-from-a-container.md.

## [2026-12-06] decision | Stable on systemd, test builds in Docker; no Ghostty on the server
Revisit after the spike, on the owner's word: the stable Oriel is a systemd user service on 7690,
test builds run as Docker containers on 7691. The first screen comes from a headless xterm mirror
seeded from Rex's vt redraw and re-synced when quiet. See wiki/decisions.md.

## [2026-12-06] done | Brief 02 — scaffold
Three npm workspaces (shared, server, web) on house-style 1.3.0, a Fastify 5 server with `GET /api/health`
that serves the built page, a Vite + React + Base UI + Tailwind 4 page with the logo and a Light / Dark /
System switch, `scripts/service.mjs` with the systemd unit template, and a Dockerfile and compose file for
the 7691 test container. See wiki/architecture.md.
