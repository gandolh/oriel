# Task 17: Node 26.15.0 and npm 11.21.3, in the image and locally

**Depends on:** Task 16 (the security updates of 2026-12-12). Both change the same files, so build that one first.

**Builder:** Sonnet: version numbers, and the checks that prove them.

**Before you start:** run `brief-board guide`.

## Context

Oriel runs on Node 24, which now gets security fixes only. This moves the image, the local setup and the types to Node 26.15.0, with the npm 11.21.3 that comes with it.

Node 26 has been the version with long-term support since 2026-10-28, and it gets fixes until April 2029. Node 24 gets security fixes only, until April 2028. 26.15.0 is the newest 26, a security release from 2026-12-07. It brings npm 11.21.3, so npm needs no step of its own.

## What changes

| What | Where | Now | To |
|---|---|---|---|
| The repo's Node | `.nvmrc` | no file | 26.15.0 |
| The image's Node | `Dockerfile` | `node:24-slim` | `node:26.15.0-slim` |
| `engines.node` | `package.json` | `>=24` | `>=26` |
| `engines.npm` | the root `package.json` | not set | `>=11.21.3` |
| `@types/node` | `package.json` | 24.19.1 | 26.6.12 |

"Now" is what runs on 2026-12-12. Task 16 moves the image to 24.24.0 first.

## What was tried

On 2026-12-12 a copy of this repo, with the lockfile Task 16 will leave, ran on Node 26.15.0 in a Debian container. `npm ci`, the typecheck, the build and the typecheck with `@types/node` 26.6.12 passed, and npm left the lockfile as it was.

12 web tests failed, all for one reason. Node 26 has its own `localStorage`, which is `undefined` unless Node is given a file for it, and it hides the one the test environment (happy-dom or jsdom) sets up. The app itself is not affected: browsers have their own. These files failed:

- `web/src/features/access/useAccess.test.tsx`
- `web/src/features/theme/ThemeSwitch.test.tsx`

`execArgv: ["--no-experimental-webstorage"]` under `test` in the Vitest config that runs these files turns Node's version off. With it, all of them passed. Node 24 accepts the flag too.

Not tried: the lint, the image, and anything that needs a browser.

## Decisions

All settled. None is open.

- **npm 11.21.3, not 12.** It comes with Node 26. npm 12 comes with Node 27; before that, every image and machine would need an extra install step for it.
- **The exact version in `.nvmrc` and the image.** The two say the same number, so a check on the laptop and a run in the image use the same Node.
- **`engines` says `>=26`.** The repo is tested on 26 only, and npm then warns on an older Node.
- **The stable service moves with the machine, not with this brief.** Its unit stores the path of the Node that installed it, so it keeps running on the old one until the owner runs `npm run service:update`.
- **If something here can't run on 26 and a small change doesn't fix it, stay on 24.24.0.** It has the same security fixes. Undo the version lines, say what failed in the outcome, and write a todo.

## What to do

1. `nvm install 26.15.0`. It installs beside the Node you have and doesn't change the default. Run every command below through `nvm exec 26.15.0`.
2. Set the versions in the table. Then `npm install --ignore-scripts`, and `npm ci`.
3. Add `execArgv: ["--no-experimental-webstorage"]` to the Vitest config that runs the files above.
4. `git grep -nE "Node(\.js)? ?(>= ?)?2[0-5]|node:2[0-5]|24\.2[24]\.[01]" -- '*.md'`: change the lines that say what the repo needs or runs today (README, docs, wiki), and leave the dated ones.
5. Run `npm run check`.
6. Don't build the image: the controller does that after the hand-back.

## Files you OWN

- `.nvmrc`
- The `package.json` files in the table, and their `package-lock.json`
- `Dockerfile`
- The Vitest config, for `execArgv` only
- The lines in README, `docs/` and `corpus/wiki/` that name the Node version, and `corpus/log.md`

## Files you must NOT touch

- The app's source, except where Node 26 or its types force a change. Name each one in the outcome.
- Every other dependency, the lint rules, the compiler's flags and any `.env`.

## Acceptance

- `nvm exec` with no number, at the root, uses 26.15.0.
- `npm ci` and the checks of the last step exit 0 on it, and the number of tests is the same as before.
- The files listed above pass, with no change to the tests themselves.
- The controller's image build passes, the container answers its health check, and `node --version` in it says v26.15.0.
- The outcome names the owner step: `npm run service:update` after the machine's Node has moved.
- `bash corpus/lint.sh` is clean.

## Outcome (2026-12-14)

Built in 1daf3e9 and c585ce0. `.nvmrc` says 26.15.0; `nvm exec npm --version` at the root runs Node v26.15.0 with npm
11.21.3. The `Dockerfile` names `node:26.15.0-slim` in both stages; `engines` is `node >=26` and `npm >=11.21.3`;
`@types/node` is 26.6.12; `execArgv: ["--no-experimental-webstorage"]` is under `test` in the root `vitest.config.ts`
(the one config that runs the web tests). No source file or test changed.

- `npm install --ignore-scripts` and `npm ci` on 26.15.0: exit 0, audit 0. The lockfile moved only for `@types/node` and
  `engines`.
- `npm run check` on 26.15.0: exit 0, 51 test files and 432 tests, the same count as Task 16.
- The README and `docs/` name no Node version. `architecture.md` now says Node 26 and the image's 26.15.0. The spike pages
  and older briefs keep their dated Node 24 lines.

**Checks skipped:** the image build, its health check and `node --version` in it: the controller's step. **Owner steps:**
`npm run service:update` after the machine's Node has moved (vps-deploy Task 66); the stable service keeps running on the
old Node until then.
