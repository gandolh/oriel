# 05 — Access: the token link, the cookie, Host and Origin checks

## Context

The owner chose a sign-in even on `127.0.0.1` ([decisions.md](../../wiki/decisions.md), "A token link,
then a cookie"): other Docker containers on the machine reach Oriel's port through `host.docker.internal`
and can send any header (`corpus/wiki/spike-rex-from-a-container.md`), and only a secret tells them from
the owner's browser. This brief lands before any route that reaches Rex (brief 06 adds the first), because
every `service:update` puts the stable service on 7690 in front of the owner's sessions.

**Oriel has its own name: `http://oriel.localhost:<port>/`.** Cookies are not separated by port (RFC 6265
§8.5), so a cookie on `127.0.0.1` or `localhost` goes to every local server, including a container's web
UI the owner opens in the same browser, which could then replay it with a forged Host and Origin. A
host-only cookie on `oriel.localhost` goes to no other server. Chromium resolves `*.localhost` to loopback
itself; the controller checked on 2026-12-06 that headless Chrome in WSL and Edge on Windows both load
`http://oriel.localhost:7690/` from the WSL service. The stable service (7690), a test container (7691)
and `npm run dev` (Vite on 5190) still share one jar under that name, so the cookie is named per port.

The link carries the token in the fragment, `http://oriel.localhost:7690/#token=…`, not the query: a
browser never sends a fragment to a server, so the token can't reach a request log, the journal or a
Referer. The page reads it, trades it for the cookie with a POST, and removes it from the address.

**The secret must not land in tool output either.** Only `npm run link` prints a link; nothing else does,
and tests and checks never use the owner's secret file (they set `ORIEL_SECRET_FILE` to a temp folder).

Read `corpus/wiki/architecture.md` for the settings and the three ways to run Oriel. Follow the
code-structure skill (auth and security headers are `plugins/`; the session exchange is a feature) and the
base-ui skill for the sign-in screen.

## Files you OWN

- `server/src/plugins/` (new: access, security headers), `server/src/features/session/` (new),
  `server/src/config.ts`, `server/src/app.ts`, `server/src/server.ts`, `server/src/testing/buildTestApp.ts`
- `shared/src/api.ts` (the session schemas)
- `web/src/features/access/` (new), `web/src/App.tsx`, `web/src/lib/api.ts`, `web/vite.config.ts`,
  `web/index.html`
- `scripts/link.mjs` (new), `scripts/service.mjs` (print the link), `package.json` scripts
- `Dockerfile`, `compose.yaml` (the test container's own secret)
- `corpus/wiki/access.md` (new), `corpus/wiki/architecture.md`, `CLAUDE.md` (Commands)

## Files you must NOT touch

- `server/src/domain/` (Rex, streams and mirror don't change)
- `src/`, `build.zig`, `tools/`, `docs/`, `design/`

## What to do

1. **Settings** (`config.ts`): `ORIEL_SECRET_FILE` (default `$XDG_CONFIG_HOME/oriel/secret`, else
   `~/.config/oriel/secret`) and `ORIEL_PUBLIC_PORT` (the port the browser sees; default `ORIEL_PORT`; the
   dev script sets 5190, the Vite port).
2. **The secret.** At start, read the secret file; if it is missing, create its folder (`0700`) and the
   file (`0600`, exclusive create) with 32 random bytes, base64url. Refuse to start if the file is readable
   by anyone but the owner. Rotating it is deleting the file and restarting (say so in `access.md`).
3. **Host check** (a root `onRequest` hook in `server/src/plugins/`, so it also runs for WebSocket
   upgrades added later): the Host header must be `oriel.localhost:<public port>`. A GET or HEAD with Host
   `127.0.0.1:<public port>` or `localhost:<public port>` gets a 308 to the same path on
   `oriel.localhost` (the browser keeps the fragment), except `GET /api/health`, which answers on those
   two names too so scripts can probe `127.0.0.1`. Anything else gets 421 with the error body. This stops
   DNS rebinding.
4. **Origin check:** a request that changes state (any method but GET and HEAD) and every WebSocket
   upgrade must carry the Origin `http://oriel.localhost:<public port>`; otherwise 403. No GET changes
   state anywhere in Oriel, which is what makes this enough.
5. **The session exchange** (`server/src/features/session/`): `POST /api/session` with `{ token }` compares it with the
   secret in constant time (`crypto.timingSafeEqual` over equal-length digests); a match answers 204 and
   sets the host-only cookie (no `Domain` attribute) `oriel_<public port>` = HMAC-SHA256(secret,
   "oriel-cookie"), base64url, with `HttpOnly`, `SameSite=Strict`, `Path=/` and `Max-Age` 400 days
   (Chrome's cap); a mismatch answers 401. `GET
   /api/session` answers `{ signedIn }`. `DELETE /api/session` clears the cookie.
6. **The gate:** every `/api/*` route needs the cookie (compared in constant time) except `POST` and `GET
   /api/session` and `GET /api/health`; without it, 401. No such route exists yet; the tests register one. The page's static files load without it (they hold
   no data), so the page can do the exchange. Any WebSocket route added later is covered by the same hook.
7. **Security headers** on every reply: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`,
   and a `Content-Security-Policy` of `default-src 'self'; script-src 'self' <hash>; style-src 'self'
   'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none';
   form-action 'self'`. The page's inline theme boot script gets a `sha256-` hash computed from the built
   `index.html` at start, never `'unsafe-inline'` for scripts; styles allow inline because xterm.js adds
   style elements (brief 08).
8. **Logging:** request bodies are never logged, and a test proves the token appears in no log line
   during an exchange.
9. **The page** (`web/src/features/access/`): at load, if the address has `#token=`, POST it, then
   `history.replaceState` to drop the fragment whatever the answer. Then `GET /api/session`; signed out,
   show a sign-in screen in place of the app: Oriel's mark and name, one line saying to open the link that
   `npm run link` prints, and nothing else. A 401 from any later call returns to it.
10. **The link:** `npm run link` reads the secret file (from `ORIEL_SECRET_FILE` or the default) and prints
    `http://oriel.localhost:<port>/#token=…` (`--port`, default 7690; `--dev` for 5190; `--test` reads the
    test container's secret with `docker compose exec` and uses 7691). It is the only command that prints
    a link. `service:install`, `service:update` and `test:up` end with one line naming `npm run link` (and
    its flag), never the link itself.
11. **The test container** keeps its own secret: `ORIEL_SECRET_FILE=/state/secret` on a named volume
    mounted at `/state`, created in the image owned by uid 1000 so the server can write it. `docker compose
    down -v` throws it away.
12. **`corpus/wiki/access.md`:** what is checked where, the cookie and why it is named per port, the
    fragment and why, the `oriel.localhost` name and why, the secret file and how to rotate it, that no GET
    changes state, and the known limit (a process running as the owner can read the secret file).

## Acceptance

- `npm run check` passes, with tests for: a wrong, missing and `evil.example` Host refused with 421; a GET of
  the page on `127.0.0.1` and `localhost` redirected with 308, an API call there refused with 421, and
  `/api/health` answering there; a POST and an upgrade request without the right Origin refused with 403; the exchange (right token → 204 and a
  cookie with every attribute above; wrong token → 401); `/api/*` without the cookie → 401, with it → 200;
  `/api/health` and the static page open; the secret file created `0600` in a `0700` folder, reused when
  present, and a group-readable file refused at start; the token in no log line; the security headers.
- On a spare port (7693, `ORIEL_SECRET_FILE` in a temp folder): opening the printed link in a headless
  browser lands signed in on `oriel.localhost` with no fragment left in the address; a fresh browser
  context shows the sign-in screen; `curl` with `Host: evil.example:7693` gets 421. From a Docker
  container (`docker run --rm curlimages/curl` to `host.docker.internal:7693`): its own Host gets 421, and
  a forged `Host: oriel.localhost:7693` with a wrong token gets 401 from `POST /api/session` (no Origin:
  403; with a forged Origin: 401). The controller repeats the sign-in on the test container and only the
  refusals on the stable service.
- `bash corpus/lint.sh` passes.

## Outcome (2026-12-06)

Built as written: the settings, the secret file, the Host / Origin / cookie checks in one root hook
(`server/src/plugins/access.ts`), the session exchange (`server/src/features/session/`), the security headers,
the sign-in screen (`web/src/features/access/`), `npm run link`, the test container's own secret, and
`corpus/wiki/access.md`. See [access.md](../../wiki/access.md).

Choices the brief left open:

- An API path on `127.0.0.1` or `localhost` other than `GET /api/health` gets 421, not a 308: item 3 says
  GET and HEAD are redirected, the acceptance says an API call there is refused with 421; only page paths redirect.
- The gate matches the decoded path with its first segment `api` in any case, so `/%61pi/...` is gated, and an
  unknown API path answers 401 (not 404) without the cookie. `DELETE /api/session` needs the cookie.
- `POST /api/session` takes at most 1 KiB (413 over that) and a token of 1 to 256 characters (400 otherwise).
- The secret is also refused if its file belongs to another user or holds fewer than 32 characters.
- `ORIEL_SECRET_FILE` and `XDG_CONFIG_HOME` are read by `config.ts`; `scripts/link.mjs` repeats the default path
  rule. The page treats an unreachable server as signed in, so the health line says it is down.
- New error codes `unauthorized` (401), `forbidden` (403) and `misdirected` (421).

Checks run: `npm run check` (passes), then on a built server on 7693 with a temp secret: the printed link signs
in a headless browser on `oriel.localhost` with no fragment left and no readable cookie; a fresh context shows
the sign-in screen; `Host: evil.example` gets 421; from a container, its own Host gets 421, a forged Host with
no Origin gets 403 and with a forged Origin and a wrong token gets 401; the server log held no token.

Not built: nothing deferred. The controller still has to check: the sign-in on the test container
(`npm run test:up`, then `npm run link -- --test`; the Dockerfile and compose changes were not built here), the
refusals on the stable service after `npm run service:update` (its secret file is made at that first start;
`npm run link` then prints the link), and `npm run dev` with a temp `ORIEL_SECRET_FILE` (not run here; Vite
passes Host and Origin through its proxy).
