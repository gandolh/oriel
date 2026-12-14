# Task 16: Security updates: Node 24.24.0 and the dev tools

**Depends on:** Step 1 waits for my-personal-skills 70 (house-style 1.9.0); the other steps don't.

**Builder:** Sonnet: pinned versions and the checks that prove them.

**Before you start:** run `brief-board guide`.

## Context

`npm audit` reports 11 findings here. One is critical, in `shell-quote`, which only the `dev` script's process runner uses. This brief takes them to zero and moves the Docker test build to a pinned Node.

It comes from an audit of every dependency in the estate on 2026-12-12. A package moves for one of three reasons: a known fault, the end of its support, or a fix this repo needs. A newer version alone is not a reason.

## What reaches the running app

In the running server: `glob` and `minimatch` under the static files plugin, which never get a pattern from a request. The rest is in the dev and lint tools. The stable service runs on this machine's own Node, not on an image, so it needs the owner step below.

## What changes

| Folder | `npm audit` today | After |
|---|---|---|
| root | 11 (2 critical, 9 moderate) | 0 |

The After column was tested on a copy of each lockfile. On 2026-12-12 that lockfile also went through an install, the typecheck, the tests and a build in a container on Node 26.15.0; Task 17 has the result. No lint, no image build and no run on Node 24 yet; that is this brief's job.

| Package | Now | To | Where | Why |
|---|---|---|---|---|
| `concurrently` | 10.0.5 | 10.1.0 | `package.json` | brings `shell-quote` 1.12.0 (**critical**: command injection in `quote()`) |
| `@fastify/static` | 10.1.5 | 10.1.10 | `server/package.json` | brings `glob` 14 and `minimatch` 11, whose older versions a crafted pattern can exhaust |

These follow inside the ranges the lockfile already allows: `glob` 14.0.9, `minimatch` 11.0.12, `shell-quote` 1.12.0.

| Image | Now | To | Why |
|---|---|---|---|
| Node, in `Dockerfile` | `node:24-slim` | `node:24.24.0-slim` | two security releases (2026-11-10 and 2026-12-07): faults in the HTTP parser, HTTP/2 and TLS that a request can reach |

## Decisions

All settled. None is open.

- **The image names an exact Node version** from now on, as the other repos do. `node:24-slim` takes whatever the build machine has cached.
- **Node 26 comes next, in Task 17.** 24.24.0 is the safe stop on the way, and the fallback. Built in one run, the two need one image build, after Task 17.
- **If one new version breaks something a small change can't fix, leave that one at its old version**, finish the rest, and say so in the outcome and in a todo. Nothing here is worth a rewrite.
- **Never `npm audit fix --force`.** What it offers here are downgrades.

## What to do

1. House-style first, as its own commit: `npm run house-style:sync -- house-style-v1.9.0`, then `eslint` 10.17.0 and `typescript-eslint` 8.75.0 in the `package.json` beside it. Fix what the newer lint finds without lowering a rule.
2. Set the versions above. Then `npm install --ignore-scripts`, and `npm update --ignore-scripts minimatch glob`, because a plain install keeps the old copies the lockfile already holds. Then `npm audit fix --ignore-scripts`.
3. In the outcome, name the owner step: the stable service runs on the machine's own Node, not on the image's. vps-deploy's Task 66 moves the machine to Node 26.15.0, and `npm run service:update` then points the service's unit at it. Until then the service stays on 24.22.1.
4. The image, as its own commit: the new Node in the files named above. Then `grep -rn '24\.22\.1\|bookworm' --include='*.md' docs corpus/wiki README.md`: change the lines that say what runs today, and leave the dated ones.
5. Run `npm run check` at the root.
6. Don't build the image: the controller does that after the hand-back.

## Files you OWN

- Every `package.json` named above, and `package-lock.json`
- `vendor/house-style/`, through the sync only
- `Dockerfile`
- `corpus/wiki/status.md`, the pages that name a version, `corpus/log.md`

## Files you must NOT touch

- The app's source, except where a new version's types or lint force a change. Name each one in the outcome.
- The lint rules and the compiler's flags, and any `.env`

## Acceptance

- `npm audit` reports 0, and `npm ci` passes with install scripts still blocked.
- The checks of the last step all exit 0.
- The Docker test build serves the page and lists sessions from a Rex started for the test. Never print the stable service's secret.
- The controller's image build passes, its container answers its health check, and `node --version` in it says v24.24.0.
- `bash corpus/lint.sh` is clean.

## Outcome (2026-12-14)

Built in c8102aa (house-style 1.9.0, `eslint` 10.17.0, `typescript-eslint` 8.75.0; the lint found nothing to fix), 3a291c1
(`concurrently` 10.1.0, `@fastify/static` 10.1.10, `glob` 14.0.9 and `minimatch` 11.0.12 by `npm update`) and f559abc
(`Dockerfile` on `node:24.24.0-slim`, and the version in `architecture.md`). No source file changed.

- `npm audit`: 0 (was 11) in the root lockfile. `npm audit fix` changed nothing further. `npm ci` passes with install
  scripts blocked.
- `npm run check`: exit 0, 51 test files and 432 tests (Task 17 compares to this count).

**Checks skipped:** the image build, its health check, `node --version` in it, and the Docker test build serving the page
and listing sessions: the controller's step. **Owner steps:** `npm run service:update` after the machine's Node has moved
(vps-deploy Task 66); the stable service stays on 24.22.1 until then.
