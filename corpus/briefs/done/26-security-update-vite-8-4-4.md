# Task 26: Security update: Vite 8.4.4

**Depends on:** nothing.

**Builder:** Sonnet: one pinned version, and the checks and the size table that prove it.

**Before you start:** run `brief-board guide`.

Filed 2026-12-20 from the todo [vite-dev-server-advisory](../../todos/vite-dev-server-advisory.md), seen by Task 24.

## Context

`npm audit` reports one finding, checked again on 2026-12-20: GHSA-p4f5-76q4-ffq7 (critical) for `vite` 8.3.0 to
8.3.6, a development server reachable over the network that permits remote code execution. `web/package.json` pins
`vite` at 8.3.5; `@vitejs/plugin-react` 6.1.1 asks for `^8.0.0` and brings 8.4.1 beside it, outside the range. The fix
is 8.4.4, the `latest` tag on 2026-12-20.

What reaches whom: only `npm run dev` starts Vite, and `web/vite.config.ts` binds its server and its preview to
loopback. The stable service and the test container serve the built page and never start Vite. So the risk is a page
open in a browser on this machine reaching the dev server; the update closes it without reasoning about whether
loopback is enough.

This is the reason Task 16's rule allows: a known fault. A newer version alone is not a reason.

## Decisions

All settled. None is open.

- **`vite` pinned at exactly 8.4.4** in `web/package.json`. If `npm ls vite` then shows one copy, good; if
  `@vitejs/plugin-react` still keeps its own 8.4.1, leave it: it is outside the advisory's range.
- **The build's JS size is compared** before and after, in the same table shape as
  [ui-sdk-trial.md](../../wiki/ui-sdk-trial.md) uses, so the trial's numbers stay comparable. A change over 2 KB
  gzipped gets a sentence on where it came from.
- **Never `npm audit fix --force`.**
- **If 8.4.4 breaks the build or the dev server** in a way a small config change can't fix, stop and say so in the
  outcome and a todo; don't move to another minor.

## What to do

1. Record the build's JS sizes on today's tree (`npm run build`, then the sizes of `web/dist/assets/*.js`, raw and
   gzipped).
2. `vite` to 8.4.4 in `web/package.json`, then `npm install --ignore-scripts`. `npm audit` must report 0.
3. `npm run build` again and record the sizes beside the first ones.
4. Start `npm run dev` as a background task, open the page on loopback, sign in with a fresh link and open an
   `oriel-test-` session: the terminal draws and takes typing. Stop the dev server and close the session.
5. `npm run check` once at the end.

## Files you OWN

- `web/package.json` (the `vite` line), `package-lock.json`
- `corpus/wiki/ui-sdk-trial.md` (the size table gets a dated row), `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- `web/vite.config.ts` unless 8.4.4 refuses today's config; name the change in the outcome if so
- Every other dependency, the app's source, any `.env`
- Any Rex session not labelled `oriel-test-`. Never restart Rex.

## Acceptance

- `npm audit` reports 0, and `npm ci` passes with install scripts blocked.
- The dev server serves the page on loopback and the terminal works (step 4); no screenshot goes into git.
- `npm run check` exits 0 with the same test count as before.
- The size table has the before and after rows.
- `bash corpus/lint.sh` is clean.
- The outcome names the owner step: none for the stable service (it serves the built page; a rebuild ships the same
  code), unless the build's output changed, in which case `npm run service:update`.

## Outcome (2026-12-21)

Built as decided, in one commit; `vite` is pinned at exactly 8.4.4 in `web/package.json`. `npm ls vite` shows one copy
(8.4.4, also under `@vitejs/plugin-react` and `@tailwindcss/vite`); the nested 8.3.5 under `web/node_modules` is gone,
and the lockfile lost its nested wasm-runtime entries with it (rolldown moved from 1.3.4 to 1.5.1, `@oxc-project/types`
to 0.163.0). No config change was needed.

- **Sizes**, gzipped, from a clean build on each side: main entry 161,871 and total 281,343 bytes before; 160,514 and
  279,239 after (-2,104; the terminal chunk 118,997 to 118,247). Over 2 KB, so the table says where it came from: the
  bundler, not the app. The rows are in [ui-sdk-trial.md](../../wiki/ui-sdk-trial.md). Before this, the checkout's
  `node_modules` predated Task 24 and had no `@ui-sdk`, so the baseline needed an `npm ci --ignore-scripts` first.
- **Audit:** `npm audit` reports 0; `npm ci --ignore-scripts` passes.
- **Dev server (step 4):** `npm run dev` ran with a temporary secret file, not the owner's; Chromium opened the page on
  loopback through a fresh link, made an `oriel-test-` session, drew its prompt and, after a click on the terminal,
  took a typed `echo` and showed its output. No page errors; the session was killed and Rex's list was the same
  afterwards; both servers stopped. The first try typed without clicking the terminal and nothing arrived: the page
  does not focus it on its own, as before.
- **Acceptance:** `npm run check` exit 0, 72 files and 611 tests before and after. The built page changed, so the owner
  step is `npm run service:update`.
