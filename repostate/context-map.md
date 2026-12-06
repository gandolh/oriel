# Agent context map

Last updated: 2026-12-05 (history cleaned of private details; 0.5.0 released and deployed).
Read first; load linked context lazily. Keep this file short: the handoff and where things are. Durable
evidence goes in `docs/`; Git history holds what happened. This repository is public: nothing about the
owner's machines, tailnet, accounts or private repositories goes here (AGENTS.md). Operational detail
(machines, deployment, signing and package-upload credentials) is kept in the owner's private
`setup-repo`, not here.

## Where things are

| What | Where |
|---|---|
| Plan, phases, owner's decisions, open items | [docs/PLAN.md](../docs/PLAN.md) ("Open items") |
| 0.5.0 split layout and three views: design, steps, results | [docs/split-layout.md](../docs/split-layout.md) |
| How the bridge is built | [docs/architecture.md](../docs/architecture.md) |
| Users' install, setup and troubleshooting | [docs/user-guide.md](../docs/user-guide.md) |
| Security reviews (latest: the 0.5.0 surface) | `docs/security-review-*.md` |
| Upstream checks after each release | [docs/upstream-check.md](../docs/upstream-check.md), the `upstream-intake` skill |
| Release and packaging | `tools/release.sh`, `tools/packaging.sh`, [packaging/README.md](../packaging/README.md) |
| Zig practice | [docs/zig-idiom-audit-2026-11-26.md](../docs/zig-idiom-audit-2026-11-26.md) |
| The owner's notes from daily use | [docs/feedback.md](../docs/feedback.md) |
| History rewrite of 2026-12-05 (old and new commit IDs) | [docs/history-rewrite-2026-12-05.md](../docs/history-rewrite-2026-12-05.md) |
| Workflow state | `python3 repostate/repostate.py status` (workflows `release`, `upstream-check`) |

## Handoff

Rewritten before every commit (AGENTS.md); read it first. State at 2026-12-05.

**Released and deployed: 0.5.0** (tag `v0.5.0`): GitHub Release with signed `SHA256SUMS`; Homebrew tap and
AUR `rweb-bin` at 0.5.0; deployed on every machine through `setup-repo` and checked through Serve; the
owner's own phone check passed. The post-release upstream check is recorded (nothing to take in).

**History rewritten** (owner's decision, 2026-12-05): private details were removed from every commit, the
seven tags re-pointed, `main` and the tags force-pushed. Commit IDs before that date no longer exist;
[docs/history-rewrite-2026-12-05.md](../docs/history-rewrite-2026-12-05.md) maps the tags. Release
binaries and archives were not rebuilt: they still report the old commit IDs. Commits are now also
checked against the owner's private-term list, kept outside the repository (`tools/private-terms-check.sh`,
run by `.githooks/pre-commit` and `.githooks/commit-msg`).

**Waiting on others:** winget: the 0.4.0 package awaits review in `microsoft/winget-pkgs` (#496491);
0.5.0 follows once it is accepted (`tools/packaging.sh` already makes its manifests).

**Next:** nothing due. Open items and the owner's open choices are in [docs/PLAN.md](../docs/PLAN.md)
"Open items"; the next release's scope is the owner's to set.
