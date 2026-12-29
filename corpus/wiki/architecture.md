---
summary: How Oriel's TypeScript is laid out and run, as built by brief 02 on 2026-12-06. Three npm workspaces (@oriel/shared with the zod contract, @oriel/server on Fastify 5, @oriel/web on Vite, React, ui-sdk and Tailwind 4), the three ways to run it and their ports (stable systemd service 7690, Docker test container 7691, dev server 7692 with Vite on 5190), the seven settings the server reads (ORIEL_PORT, ORIEL_HOST, ORIEL_CONTAINER, REX_SOCKET, ORIEL_PUBLIC_PORT, ORIEL_SECRET_FILE, ORIEL_FOLDERS_FILE), and the file with the list of folders. Brief 03 added the Rex control client (see rex-client.md); brief 05 the access checks (see access.md); brief 07 (2026-12-09) the viewers feature, a WebSocket per viewed block through @fastify/websocket (see viewers.md); brief 08 (2026-12-09) the sessions routes and the page's session list and terminal on xterm.js 6 (see terminal.md); brief 20 (2026-12-18) the status model and the events socket that feeds the page's list (see session-status.md); brief 24 (2026-12-18) moved the page's parts from Base UI to ui-sdk, a trial, and added its agent bridge (see ui-sdk-trial.md).
updated: 2026-12-30
---

# Architecture

Oriel is a Node server beside Rex and a React page the browser loads from it. The decisions behind the
shape are in [decisions.md](decisions.md); the spike's socket mount is in
[spike-rex-from-a-container.md](spike-rex-from-a-container.md).

## Workspaces

npm workspaces on Node 26, one `tsconfig.base.json` extending the vendored house-style base. The layout
follows the owner's code-structure and base-ui skills (the latter where it doesn't name Base UI's own API, while the
ui-sdk trial runs).

| Workspace | Holds |
| --- | --- |
| `shared/` (`@oriel/shared`) | The API contract as zod schemas: the health answer, the session exchange, the error body, the viewer protocol (`viewer.ts`), the sessions routes' bodies (`sessions.ts`) and the events socket's messages (`events.ts`). Built to `dist/` by `tsc -b`. |
| `server/` (`@oriel/server`) | Fastify 5. `server.ts` listens, `app.ts` builds, `config.ts` reads the environment. `plugins/` holds the error handler, the page (static files plus the fallback to `index.html`), the access hook (Host, Origin, cookie and key gate) and the security headers; the `health` feature folder is `GET /api/health` and the `session` feature folder is the sign-in exchange (`/api/session`), `GET /api/health` (with the identity proof for a challenge) answering `{ ok: true, version, rex: { state, apiRevision? } }`. The `sessions` feature folder lists, makes and attaches Rex's sessions (`/api/sessions`, see [terminal.md](terminal.md)). The `viewers` feature folder is the WebSocket a page views a block through (`GET /api/sessions/:sessionId/blocks/:blockId/view`, on `@fastify/websocket`, see [viewers.md](viewers.md)), and the `events` feature folder the WebSocket that pushes every session's status (`GET /api/events`, see [session-status.md](session-status.md)). `server/src/domain/rex/` holds the Rex client and session model, `server/src/domain/status/` the status model, `server/src/domain/mirror/` the streams and mirrors; `server.ts` creates and starts them, and `app.ts` takes them and closes them with the app. |
| `web/` (`@oriel/web`) | Vite, React 19, ui-sdk (`@ui-sdk/react` and `@ui-sdk/core`, a trial since 2026-12-18, see [ui-sdk-trial.md](ui-sdk-trial.md)), Tailwind 4. One stylesheet with light-dark tokens (ui-sdk's `layer.css` imported first), a folder of ui-sdk wrappers, a theme feature folder (the Light / Dark / System switch), the health feature folder, the access feature folder (the sign-in screen and the code exchange), the sessions feature folder (the list, fed by the events socket, and the form) and the terminal feature folder (xterm.js 6 with its WebGL and fit addons, loaded when a session first opens; see [terminal.md](terminal.md)), plus `web/src/agent/`, the agent bridge: ui-sdk's `createAgent` behind a default-deny policy, its tools offered through WebMCP where the browser has it. The theme store and boot script are vendored under `web/vendor/theme/`. |

`vendor/house-style/` is the owner's shared lint, format and type configs, copied in by
`npm run house-style:sync`; never edit it. `npm run check` runs typecheck, lint, format, the convention
checks (knip, dependency-cruiser, check-base-ui, check-structure) and the tests. The lint includes the block
named "oriel/ui-sdk-only-in-wrappers", which refuses `@ui-sdk/*` outside `web/src/components/ui/` and `web/src/agent/`,
since check-base-ui sees only Base UI's imports.

Upstream's Zig bridge was removed on 2026-12-06; the tag `upstream-reference` keeps it
([upstream.md](upstream.md)).

## Three ways to run it

| Way | Port | How |
| --- | --- | --- |
| Stable | 7690 | A systemd user service, `oriel.service`, started after `rex.socket`, running a release copied out of the checkout (below), on the sockets `oriel.socket` holds (`127.0.0.1` and `[::1]` on the port of the service unit's `ORIEL_PORT`, kept bound across restarts and crashes; see [access.md](access.md)). `npm run service:install` builds, stages the release, writes both units from `scripts/oriel.service` and `scripts/oriel.socket` into the user's systemd folder, reloads, and enables and starts the socket, then the service. `service:update` does the same and restarts the service; on an install without the socket it stops the service, starts the socket, then the service. `service:rollback` swaps `app` and `app.prev`, rewrites the units and restarts (a second one goes forward again; it refuses, changing nothing, when there is no `app.prev`, no unit, or an `app.prev` without the `release.json` that install and update write since 2026-12-11: such a release binds the port itself and could not start while the socket holds it). `service:remove` stops and disables both units in one call and deletes them and the releases. |
| Test build | 7691 | A Docker container from the `Dockerfile` (build stage, then `node:26.15.0-slim` as uid 1000). `compose.yaml` publishes `127.0.0.1:7691` and `[::1]:7691`, mounts Rex's socket folder at `/rex` and a named volume at `/state` (its own secret), and sets no restart policy. The container drops every capability, sets `no-new-privileges` and runs on a read-only filesystem: only `/state` (the volume) and `/tmp` (a tmpfs) are writable. `npm run test:up` and `test:down`. |
| Development | 7692, 5190 | `npm run dev`: the server on 7692 (`ORIEL_PUBLIC_PORT=5190`, its own secret file `secret-dev`) and Vite on 5190, which proxies `/api` to the server, WebSockets included. Vite listens on `127.0.0.1` with CORS off: the page loads from Vite itself and needs no cross-origin reads, and Vite's default CORS answers any `*.localhost` page. Runs beside the other two. |

### The stable release lives outside the checkout

The stable service never runs the checkout's `dist/` folders: `npm run typecheck` (so every
`check:fast`) rewrites `server/dist` with `tsc -b`, and `vite build` empties `web/dist`, so a crash or a
reboot would start whatever was built last. Instead `service:install` and `service:update` empty the three
`dist/` folders (`npm run clean`; `tsc -b` never deletes an output whose source is gone, and its build info lives
in them), build, copy
the manifests, the lockfile, `.npmrc` and the three `dist/` folders (the Docker runtime stage's list)
to `$XDG_DATA_HOME/oriel/app.next`, install production dependencies there with `npm ci`, and only then
rename it to `app`, keeping the one before as `app.prev`. The unit names the Node binary that ran the
script; after removing that Node version, run `service:update` again to point it at the current one.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `ORIEL_PORT` | 7690 | The port the server listens on. |
| `ORIEL_HOST` | `127.0.0.1` and `::1` | The address. Unset: both loopback addresses on one port, and Oriel refuses to start if it cannot bind either. Set, it must be `127.0.0.1` or `::1` (Oriel refuses to start otherwise), unless `ORIEL_CONTAINER=1`. |
| `ORIEL_CONTAINER` | unset | `1` only in the test container (`compose.yaml`), where `ORIEL_HOST=0.0.0.0` is needed inside the container and compose publishes it on loopback. |
| `REX_SOCKET` | `$XDG_RUNTIME_DIR/rex/server.sock` | Rex's unix socket; the control client connects to it at start. |
| `ORIEL_PUBLIC_PORT` | `ORIEL_PORT` | The port the browser sees: the Host the server expects and the cookie's name. |
| `ORIEL_SECRET_FILE` | `$XDG_CONFIG_HOME/oriel/secret`, else `~/.config/oriel/secret`; `secret-dev` in that folder under `npm run dev` | The owner's secret; created at first start. See [access.md](access.md). |
| `ORIEL_FOLDERS_FILE` | `$XDG_CONFIG_HOME/oriel/folders`, else `~/.config/oriel/folders` | The list of folders a session can be made for (below). |

Oriel is served at `http://oriel.localhost:<port>/`. `npm run link` prints the sign-in link for it.

### The list of folders

A text file the owner writes and Oriel only reads (`server/src/lib/folders.ts`), one path a line:

```text
# the folders I work in
~/code/atlas
/srv/borealis
```

- A path begins with `/` or `~/`, which is the home of the user the server runs as. Spaces around it are dropped.
- Every other line is skipped, without a word: an empty line, a comment, a relative path, and a path with a `.` or `..`
  part, which would name another folder than its last part says.
- The last part is the folder's name, and the label of its session. Of two folders with one name the first has the
  session; the second is listed as taken.
- The file is read at every request that needs it, so a change needs no restart. A missing file is an empty list, and so
  is one that can't be read, with a warning in the log.

The routes are in [access.md](access.md#the-routes-for-folders).

## Not built yet

The page shell (Rex for Mac's look, tabs, the manifest) and split panes are planned briefs ([status.md](status.md)). The page shows one block
of one session ([terminal.md](terminal.md)) over the viewer socket ([viewers.md](viewers.md)); the control client
([rex-client.md](rex-client.md)), the streams ([streams-and-mirror.md](streams-and-mirror.md)) and the access
checks ([access.md](access.md)) are built.
