---
summary: How Oriel decides who may talk to it, as built by brief 05 on 2026-12-06. The page lives at oriel.localhost:<port> and nothing else is served (421, or a 308 for a page load on 127.0.0.1 or localhost; /api/health answers on those names too); state-changing requests and upgrades need Oriel's exact Origin (403); a target that is not a plain path gets 400; every /api route but the session exchange and health, judged by the route Fastify matched, needs a host-only per-port cookie (401), which POST /api/session hands out for the token from the link `npm run link` prints, a token that rides in the URL fragment. The secret file, how to rotate it, the security headers, why no GET changes state, and the known limit.
updated: 2026-12-06
---

# Access

Why there is a sign-in at all, and the rejected alternatives, are in [decisions.md](decisions.md) ("A token
link, then a cookie, under Oriel's own name"). This page says what is checked, where, and how to operate it.

## What is checked, in order

All of it runs in one root `onRequest` hook, `server/src/plugins/access.ts`. Fastify runs that hook after
its router has picked the route, so a WebSocket route registered through Fastify's router is covered too. A
bare `server.on("upgrade")` handler would skip every hook, so Oriel must not add one.

| Check | Rule | Refusal |
| --- | --- | --- |
| Target | The request target starts with `/` (no `http://host/...` absolute form) and its path, cut at `?` or `#`, decodes. | 400 |
| Host | The header is `oriel.localhost:<public port>`. | 421, error body. Stops DNS rebinding. |
| Loopback names | A GET or HEAD of a page path on `127.0.0.1:<port>` or `localhost:<port>` is sent to the same path on `oriel.localhost` (the browser keeps the fragment). | 308 |
| Health | `GET /api/health` also answers on those two names, so scripts can probe `127.0.0.1`. | |
| Origin | Any method but GET and HEAD, and any WebSocket upgrade, carries exactly `http://oriel.localhost:<public port>`. | 403 |
| Cookie | Every `/api/*` path needs the cookie, except `POST` and `GET /api/session` and `GET /api/health`. | 401 |

An API path on a loopback name (other than health) gets 421, not a redirect: a script should not follow
one.

The gate trusts the route Fastify matched, not the target as sent. Fastify's router (find-my-way) turns
`http://x/api/session` into `/api/session`, cuts the path at `#` and decodes escapes such as `%61`, so a
check that reads the raw target can disagree with the route that runs. Until 2026-12-06 it did:
`DELETE http://x/api/session` and `DELETE /%61pi/session#%` reached the route without the cookie. Now a
request counts as an API request when its decoded path or `request.routeOptions.url` starts with `/api`
(the path in any case), and the open routes are picked by `routeOptions.url` alone. So `/%61pi/...` is
gated, and an unknown API path answers 401 rather than 404, which keeps the route list private. Every data
route must live under `/api`. The page's static files load without the cookie (they hold no data), so the
page can do the exchange. `inject()` rewrites the URL and can't send these targets, so
`server/src/plugins/access-target.test.ts` sends them over a real socket.

**No GET changes state anywhere in Oriel.** That is what makes the Origin check on non-GET requests enough;
a new route that changes state on a GET breaks the model.

## The exchange and the cookie

`npm run link` prints `http://oriel.localhost:<port>/#token=<secret>`. The token is in the fragment because
a browser never sends a fragment to a server, so it cannot reach a request log, the journal or a Referer.
The page reads it at load, and again on `hashchange`, since a link pasted into an open Oriel tab changes
only the fragment and doesn't reload the page. It drops the token from the address with
`history.replaceState` whatever the answer, and sends it
in the body of `POST /api/session` (`{ "token": "..." }`, at most 1 KiB). A match answers 204 with

```
oriel_<public port>=<HMAC-SHA256(secret, "oriel-cookie"), base64url>; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000
```

with no `Domain`, so the cookie is host-only. A mismatch answers 401, and the sign-in screen then says the
link didn't work and to run `npm run link` for a new one, unless the browser still holds a good cookie.
`GET /api/session` answers `{ signedIn }`; `DELETE /api/session` clears the cookie. Tokens and cookies are compared in constant time
(`timingSafeEqual` over SHA-256 digests of both sides). Nothing logs a request body, and a test checks that
the token is in no log line.

The cookie is named per port because browsers do not separate cookies by port: the stable service (7690),
the test container (7691) and `npm run dev` (Vite on 5190) share one jar under `oriel.localhost`, each with
its own secret. The name `oriel.localhost` exists so that no other local server gets the cookie: on
`127.0.0.1` or `localhost`, a container's web UI opened in the same browser would receive it. Chromium
resolves `*.localhost` to loopback itself. 400 days is Chrome's cap on a cookie's lifetime.

## The secret

32 random bytes, base64url, in a file read at start:

- Default `$XDG_CONFIG_HOME/oriel/secret`, else `~/.config/oriel/secret`; `ORIEL_SECRET_FILE` overrides it.
- `npm run dev` sets `ORIEL_SECRET_FILE` to `secret-dev` in the same folder unless the caller already set
  it, so the dev server never loads the stable service's secret and `npm run link -- --dev` never prints it.
- Missing: the folder is created `0700` and the file `0600` with exclusive create.
- Refused at start: a file others can read or another user owns, an empty or short one.
- The test container keeps its own at `/state/secret` on a named volume, so `docker compose down -v` throws
  it away.
- `ORIEL_PUBLIC_PORT` is the port the browser sees (default `ORIEL_PORT`; the dev script sets 5190). It
  names the Host to expect and the cookie.

**Rotating:** delete the file and restart Oriel. Every cookie stops working; run `npm run link` for the new
link. For the stable service, restart with `systemctl --user restart oriel`.

`npm run link` is the only command that prints a link: `--port N` (default 7690), `--dev` (5190, reads `secret-dev`), `--test`
(reads the container's secret with `docker compose exec`, port 7691). `service:install`, `service:update`
and `test:up` end with a line naming it. `ORIEL_SECRET_FILE` applies to it as to the server.

## Security headers

Every reply, errors and redirects included: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`
and a `Content-Security-Policy` of `default-src 'self'; script-src 'self' <hash>; style-src 'self'
'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none';
form-action 'self'`. The hash is the SHA-256 of the built `index.html`'s inline theme boot script, computed
at start, so scripts never get `'unsafe-inline'`. Styles allow inline because xterm.js adds style elements.

## The known limit

A process running as the owner can read the secret file, and so can sign in. The secret keeps out other
containers, web pages and other users, not the owner's own programs.
