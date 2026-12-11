# 09 — `npm run service:rollback`

**Depends on:** none (`scripts/service.mjs` from brief 02).
**Builder:** Sonnet 5.5.

## Before you start

Run `brief-board guide`. The repo's rules are in the root `CLAUDE.md`.

## Context

`scripts/service.mjs` keeps the release before the live one in `app.prev` (`swap()`), but no command puts it
back. After a bad `npm run service:update` the owner has to rename folders by hand. From the 2026-12-06 review
(`corpus/todos/service-rollback.md`).

### Calls made for this brief (2026-12-11)

All settled, none open. The controller's:

- **Swap, not restore.** The live release becomes `app.prev`, so a second rollback goes forward again.
- **Refuse, touch nothing.** Exit 1 with a clear message when `app.prev` is missing, or when the unit is not
  installed (checked before any rename, write or `systemctl` call).
- **Reuse the script's helpers** (`step`, `writeUnit`, `systemctl`); no new dependency. No build, no `npm ci`.
- **Safety.** A stable service runs on this machine. The test uses a temp `XDG_DATA_HOME` and `XDG_CONFIG_HOME`
  and a fake `systemctl` first on `PATH`; no one runs `service:*` against the real install.

## Files you OWN

- `scripts/service.mjs`, `scripts/service.test.ts` (new), `vitest.config.ts` (picks up `scripts/*.test.ts`),
  `package.json` (the script)
- `CLAUDE.md` (the command list), `corpus/wiki/architecture.md` (the stable row)
- `corpus/todos/service-rollback.md`, this brief, `corpus/log.md`, `corpus/wiki/status.md`

## What to do

1. Write the test first and see it fail: swap and second swap, unit rewritten for the live path, the fake
   `systemctl` sees `daemon-reload`, `restart oriel.service`, `status oriel.service --no-pager`; both refusals
   leave the folders, the unit and the `systemctl` log untouched.
2. Add the `rollback` action and the `service:rollback` script.
3. Document it where `service:install`, `service:update` and `service:remove` are.

## Acceptance

- `npx vitest run scripts/service.test.ts` passes (it failed before the action existed).
- `npm run check` exits 0, run once at the end.

## Owner steps

After the next `npm run service:update`, run `npm run service:rollback` and check the previous release is served;
run it again to go forward.

## Outcome (2026-12-11)

`npm run service:rollback` swaps `app` and `app.prev` (through a temporary `app.swap`), rewrites the unit,
restarts and prints the status; a second run goes forward again. It refuses with exit 1, changing nothing, when
the unit is not installed or `app.prev` is missing. `scripts/service.test.ts` runs the real script against a temp
data and config folder with a fake `systemctl`; it failed before the action existed. Commits af04d49, d38ad55,
5fd9547 (ESLint's default project covers `scripts/*.test.ts`). `npm run check` exit 0. Owner test: after the next
`service:update`, run `service:rollback` twice.
