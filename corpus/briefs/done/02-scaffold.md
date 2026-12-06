# 02 — Scaffold: workspaces, house style, server, page, service and test container

## Context

Oriel is TypeScript on Node: a Fastify 5 server and a React page on Vite with Base UI and Tailwind 4,
in npm workspaces, under the estate's house-style harness ([decisions.md](../../wiki/decisions.md)).
Lantern has the same shape; copy its layout and scripts, not its features. The stable Oriel runs as a systemd user
service on 7690 and test builds as Docker containers on 7691 (the decisions page); brief 01's
`corpus/wiki/spike-rex-from-a-container.md` has the socket mount that works from a container.

## Files you OWN

- `package.json`, `package-lock.json`, `tsconfig*.json`, `eslint.config.js`, `prettier.config.js`,
  `knip.config.js`, `vitest.config.ts`, `.gitignore`, `.dockerignore`, `scripts/`, `vendor/house-style/`
- `shared/`, `server/`, `web/` (new workspaces)
- `Dockerfile`, `compose.yaml`, `scripts/oriel.service` (the unit template), `scripts/service.mjs`
- `corpus/wiki/architecture.md` (new), `corpus/.planned-roots`, `CLAUDE.md` (add a Commands section)

## Files you must NOT touch

- `src/`, `build.zig`, `tools/`, `docs/` (upstream reference; brief 13 removes them)
- `design/logo/`

## What to do

1. Three workspaces, `@oriel/shared`, `@oriel/server`, `@oriel/web`, with Lantern's TypeScript setup and
   Node 24.
2. Adopt the house-style harness as the house-style skill says (vendored configs, `npm run check` and
   `check:fast`, the formatter), and the code-structure skill's server layout.
3. Server: Fastify 5 with `GET /api/health` (`{ ok: true, version }`), serving the built page in
   production. It reads `ORIEL_PORT` (default 7690), `ORIEL_HOST` (default `127.0.0.1`; `0.0.0.0` inside
   the test container) and `REX_SOCKET` (default `$XDG_RUNTIME_DIR/rex/server.sock`). No Rex code yet.
   `npm run dev` uses other ports than 7690 and 7691 (the server and Vite), so it runs beside both.
4. Page: Vite + React + Base UI + Tailwind 4 per the base-ui skill: one screen with Oriel's name, the logo
   (`design/logo/mark-32.png` copied into `web/public/`, scaled with `image-rendering: pixelated`) and the
   health status. A Light / Dark / System switch. Vite proxies `/api` to the server in dev.
5. Stable service: `scripts/oriel.service`, a systemd user unit template (`Wants=` and `After=rex.socket`,
   `Restart=on-failure`, `ORIEL_PORT=7690`), and `scripts/service.mjs` behind `npm run service:install`,
   `service:update` and `service:remove`. Install builds, writes the unit to the user's systemd folder with
   the checkout's path filled in (the path never enters the repo), reloads and enables it; update builds
   and restarts it. The script prints each step before it runs it.
6. Test container: a multi-stage `Dockerfile` (build, then a slim `node:24-slim` runtime as uid 1000) and
   `compose.yaml` publishing `127.0.0.1:7691` only, mounting Rex's socket folder as the spike found,
   `user: "1000:1000"`, no restart policy. `npm run test:up` and `test:down` wrap it.
7. `corpus/wiki/architecture.md`: the workspaces, the three ways to run it and their ports, the settings.

## Acceptance

- `npm run check` passes.
- `npm run dev` serves the page; it shows the health answer.
- `npm run service:install` leaves `systemctl --user status oriel` active, and the Windows browser loads
  `http://127.0.0.1:7690/` (screenshot path in the outcome note).
- `npm run test:up` serves the same page at `http://127.0.0.1:7691/` next to it; `npm run test:down` stops
  it.
- The workspaces are gone from `.planned-roots`; `bash corpus/lint.sh` passes.

## Outcome (2026-12-06)

Built in commits 912faee, 1c578da, 484ba65, b0e2343 and 2ef348f. Three workspaces on Lantern's setup with
house-style 1.3.0 vendored; `npm run check` passes. `npm run dev` serves the page on 5190 (proxying `/api` to
the server on 7692) and the server answers `GET /api/health`; a built server served the page, the logo and the
health answer on a spare port.

Not verified by the builder: `npm run service:install` (the unit and its status on 7690, with the browser
screenshot) and `npm run test:up` (the container on 7691). The controller runs both.

Deviations: no separate reformat commit, since the repo had no TypeScript to reformat. ESLint, Prettier and knip
skip upstream's `src/`, `tools/`, `docs/`, `tests/` and the corpus's spike scripts. The server has no Host or
Origin check yet (brief 05). The logo is `web/public/mark-32.png`; fonts are the system's. The theme store and
boot script are vendored from the libraries repository, as in Lantern.
