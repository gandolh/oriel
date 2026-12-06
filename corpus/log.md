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
