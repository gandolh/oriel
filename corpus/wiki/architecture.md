---
summary: How Oriel's TypeScript is laid out and run, as built by brief 02 on 2026-12-06. Three npm workspaces (@oriel/shared with the zod contract, @oriel/server on Fastify 5, @oriel/web on Vite, React, Base UI and Tailwind 4), the three ways to run it and their ports (stable systemd service 7690, Docker test container 7691, dev server 7692 with Vite on 5190), and the three settings the server reads (ORIEL_PORT, ORIEL_HOST, REX_SOCKET). No Rex code yet.
updated: 2026-12-06
---

# Architecture

Oriel is a Node server beside Rex and a React page the browser loads from it. The decisions behind the
shape are in [decisions.md](decisions.md); the spike's socket mount is in
[spike-rex-from-a-container.md](spike-rex-from-a-container.md).

## Workspaces

npm workspaces on Node 24, one `tsconfig.base.json` extending the vendored house-style base. The layout
follows the estate's code-structure and base-ui skills.

| Workspace | Holds |
| --- | --- |
| `shared/` (`@oriel/shared`) | The API contract as zod schemas: the health answer and the error body. Built to `dist/` by `tsc -b`. |
| `server/` (`@oriel/server`) | Fastify 5. `server.ts` listens, `app.ts` builds, `config.ts` reads the environment. `plugins/` holds the error handler and the page (static files plus the fallback to `index.html`); the health feature folder is the one route, `GET /api/health` answering `{ ok: true, version }`. |
| `web/` (`@oriel/web`) | Vite, React 19, Base UI, Tailwind 4. One stylesheet with light-dark tokens, a folder of Base UI wrappers, a theme feature folder (the Light / Dark / System switch) and the health feature folder. The theme store and boot script are vendored under `web/vendor/theme/`. |

`vendor/house-style/` is the estate's lint, format and type configs, copied in by
`npm run house-style:sync`; never edit it. `npm run check` runs typecheck, lint, format, the convention
checks (knip, dependency-cruiser, check-base-ui, check-structure) and the tests.

Upstream's Zig bridge (`src/`, `tools/`, `docs/`, `tests/`) stays as reference until brief 13; the lint,
format and knip configs skip it.

## Three ways to run it

| Way | Port | How |
| --- | --- | --- |
| Stable | 7690 | A systemd user service, `oriel.service`, started after `rex.socket`. `npm run service:install` builds, writes the unit from `scripts/oriel.service` with the checkout's path filled in (into the user's systemd folder, so the path is never in the repo), reloads and enables it. `service:update` rebuilds and restarts; `service:remove` undoes it. |
| Test build | 7691 | A Docker container from the `Dockerfile` (build stage, then `node:24-slim` as uid 1000). `compose.yaml` publishes `127.0.0.1:7691` only, mounts Rex's socket folder at `/rex` and sets no restart policy. `npm run test:up` and `test:down`. |
| Development | 7692, 5190 | `npm run dev`: the server on 7692 and Vite on 5190, which proxies `/api` to the server. Runs beside the other two. |

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `ORIEL_PORT` | 7690 | The port the server listens on. |
| `ORIEL_HOST` | `127.0.0.1` | The address. `0.0.0.0` only inside the test container, where compose publishes it on loopback. |
| `REX_SOCKET` | `$XDG_RUNTIME_DIR/rex/server.sock` | Rex's unix socket. Nothing reads it yet. |

## Not yet

No Rex client, no streams, and no Host or Origin check (brief 05 adds it).
