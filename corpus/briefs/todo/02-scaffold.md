# 02 — Scaffold: workspaces, house style, server, page, container

## Context

Oriel is TypeScript on Node: a Fastify 5 server and a React page on Vite with Base UI and Tailwind 4,
in npm workspaces, under the estate's house-style harness ([decisions.md](../../wiki/decisions.md)).
Lantern has the same shape; copy its layout and scripts, not its features. Read brief 01's outcome in
`corpus/wiki/spike-rex-from-a-container.md` for the socket mount and the port
before writing the container files.

## Files you OWN

- `package.json`, `package-lock.json`, `tsconfig*.json`, `eslint.config.js`, `prettier.config.js`,
  `knip.config.js`, `vitest.config.ts`, `.gitignore`, `.dockerignore`, `scripts/`, `vendor/house-style/`
- `shared/`, `server/`, `web/` (new workspaces)
- `Dockerfile`, `compose.yaml`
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
   the container) and `REX_SOCKET` (default `$XDG_RUNTIME_DIR/rex/server.sock`). No Rex code yet.
4. Page: Vite + React + Base UI + Tailwind 4 per the base-ui skill: one screen with Oriel's name, the logo
   (`design/logo/mark-32.png` copied into `web/public/`, scaled with `image-rendering: pixelated`) and the
   health status. A Light / Dark / System switch. Vite proxies `/api` to the server in dev.
5. Container: a multi-stage `Dockerfile` (build, then a slim runtime on `node:24-slim` running as uid 1000)
   and `compose.yaml` with the port published on `127.0.0.1` only, the Rex socket mounted as the spike
   found, `user: "1000:1000"`, `restart: unless-stopped`.
6. `corpus/wiki/architecture.md`: the workspaces, the ports, the settings, the container.

## Acceptance

- `npm run check` passes.
- `npm run dev` serves the page; it shows the health answer.
- `docker compose up -d --build` serves the page at `http://127.0.0.1:7690/` from the Windows browser
  (screenshot path in the outcome note), and `docker compose down` stops it.
- The workspaces are gone from `.planned-roots`; `bash corpus/lint.sh` passes.
