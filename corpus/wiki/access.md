---
summary: How Oriel decides who may talk to it, as built by briefs 05 and 06 (2026-12-06). The page lives at oriel.localhost:<port> and nothing else is served (421, or a 308 for a page load on 127.0.0.1, [::1] or localhost; /api/health answers on those names too). State-changing requests and upgrades need Oriel's exact Origin (403), and a target that is not a plain path gets 400. Every /api route but the session exchange and health needs a host-only per-port cookie and a per-origin key (401); a WebSocket upgrade carries the key as a protocol entry, and the viewer route (brief 07, 2026-12-09) echoes only its own protocol. POST /api/session sends both in exchange for a one-time 5-minute code from the link `npm run link` prints, which carries the code in the URL fragment. Oriel listens on 127.0.0.1 and ::1 (the stable service on sockets `oriel.socket` holds across restarts, since 2026-12-11), and `npm run link` checks who answers, with a proof bound to the address and port it dialled, before it prints. Also the secret file, how to rotate it, the security headers, why no GET changes state, the routes for tabs and panes (2026-12-29), and the known limits.
updated: 2026-12-29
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
| Host | The header is `oriel.localhost:<public port>`; a request with none gets the same answer (Node's own 400 for it is turned off). | 421, error body. Stops DNS rebinding. |
| Loopback names | A GET or HEAD of a page path on `127.0.0.1:<port>`, `[::1]:<port>` or `localhost:<port>` is sent to the same path on `oriel.localhost` (the browser keeps the fragment). | 308 |
| Health | `GET /api/health` also answers on those three names, so scripts can probe `127.0.0.1` (its `probe` flag). | |
| Origin | Any method but GET and HEAD, and any WebSocket upgrade, carries exactly `http://oriel.localhost:<public port>`. | 403 |
| Cookie and key | Every `/api/*` path needs the cookie and the key, except the routes marked open: `POST` and `GET /api/session` and `GET /api/health`. | 401 |

An API path on a loopback name (other than health) gets 421, not a redirect: a script should not follow
one.

The gate trusts the route Fastify matched, not the target as sent. Fastify's router (find-my-way) turns
`http://x/api/session` into `/api/session`, cuts the path at `#` and decodes escapes such as `%61`, so a
check that reads the raw target can disagree with the route that runs. Until 2026-12-06 it did:
`DELETE http://x/api/session` and `DELETE /%61pi/session#%` reached the route without the cookie. Now a
request counts as an API request when its decoded path or `request.routeOptions.url` starts with `/api`
(the path in any case), and only the matched route's flags open it (below). So `/%61pi/...` is
gated, and an unknown API path answers 401 rather than 404, which keeps the route list private. Every data
route must live under `/api`. The page's static files load without the cookie (they hold no data), so the
page can do the exchange. `inject()` rewrites the URL and can't send these targets, so
`server/src/plugins/access-target.test.ts` sends them over a real socket.

**Open routes are marked on the route.** A route that needs no sign-in carries `config: { access: "open" }`,
and one that also answers GET and HEAD on the loopback names carries `probe: true` beside it (only
`/api/health` does). The gate reads `request.routeOptions.config` and keeps no list of paths, so a new open
route doesn't touch the gate. Fastify copies a route's config into the automatic HEAD of a GET, and the 404
handler has none, so an unknown path, `/API/session` and `/%41PI/session` stay gated. A probe flag without
`access: "open"`, or on a method other than GET and HEAD, opens nothing, and an open route still needs Oriel's
Origin for anything but GET and HEAD. The flags are typed in `access.ts` by augmenting `FastifyContextConfig`.
Write each route's config with `satisfies FastifyContextConfig`: Fastify infers the config type from the
literal, so without it a misspelt key compiles (and leaves the route gated). Until 2026-12-11 the gate held the
open paths in a table of its own. `server/src/plugins/access-flags.test.ts` covers the flags on test routes.

**No GET changes state anywhere in Oriel.** That is what makes the Origin check on non-GET requests enough;
a new route that changes state on a GET breaks the model.

## The routes for tabs and panes

All are `POST` under `/api/sessions/:sessionId` (brief 41, 2026-12-29). None is marked open, so each needs the cookie,
the key and Oriel's Origin. No route takes a path or a command.

| Route | Body | Answer |
| --- | --- | --- |
| `/windows` | `{ idempotencyKey }` | 200 `{ windowId, blockId }` |
| `/windows/:windowId/rename` | `{ label }` | 204 |
| `/blocks/:blockId/split-right`, `/blocks/:blockId/split-down` | `{ idempotencyKey }` | 200 `{ blockId }` |
| `/windows/:windowId/close`, `/blocks/:blockId/close` | none | 204; 409 `last_window` when the session would have no window left |
| `/windows/:windowId/choose`, `/blocks/:blockId/choose` | none | 200 `{ windowId, blockId }`, the block to view; no call to Rex, where every client would switch ([rex-api.md](rex-api.md)) |

A refusal from Rex is answered with Oriel's code and words (`not_found`, `bad_request`, `conflict`), and Rex's own text
goes to the log. A session's closes run one after the other, so two at once can't close its last two windows.

## The link code, the cookie and the key

`npm run link` prints `http://oriel.localhost:<port>/#code=<payload>.<mac>`. The master secret is never in a
link. `payload` is base64url of `<expiry unix seconds>:<16 random bytes, base64url>`, the expiry is five minutes
ahead, and `mac` is base64url(HMAC-SHA256(secret, "oriel-link:" + payload)). The code is in the fragment because
a browser never sends a fragment to a server, so it cannot reach a request log, the journal or a Referer. The
page reads it at load, and again on `hashchange`, since a link pasted into an open Oriel tab changes only the
fragment. It drops the fragment from the address with `history.replaceState` whatever the answer, and sends the
code in the body of `POST /api/session` (`{ "code": "..." }`, at most 1 KiB). An old `#token=` link is dropped
the same way and shows the refused-link message without being sent anywhere.

The server accepts a code once: a valid MAC (constant time), an expiry in the future and at most 5 minutes plus
30 seconds ahead, and a nonce it has not seen (seen nonces are kept in memory until they expire). A good code
answers 200 `{ key }` and sets

```text
oriel_<public port>=<HMAC-SHA256(secret, "oriel-cookie"), base64url>; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000
```

with no `Domain`, so the cookie is host-only. `key` is base64url(HMAC-SHA256(secret, "oriel-key")). Anything
else answers 401 and the sign-in screen says the link didn't work, unless the browser still holds a good
sign-in. The page keeps the key in `localStorage` and sends it as `X-Oriel-Key` on every `/api` call.
`GET /api/session` answers `{ signedIn }`, true only with both the cookie and the key. When it can't be reached
the page shows its shell, whose health line says Oriel isn't answering, and asks again every 3 seconds (paused
while the tab is hidden, and at once when it is shown again) until it answers, then shows the sign-in screen if signed out (a code whose exchange failed that way is not sent again).
`DELETE /api/session`
clears the cookie, and the page removes the key (`signOut` in `web/src/lib/api.ts`; no screen calls it yet).
An open page learns that its sign-in ended from the events socket: a refused upgrade looks like any drop, so
each drop asks `GET /api/session`, and a "no" shows the sign-in screen (no answer changes nothing). That screen
asks again when the page is shown or focused, so an old tab follows a sign-in made in a new one (brief 35).
Codes, cookies and keys are compared in constant time (`timingSafeEqual` over SHA-256 digests of both sides).
Nothing logs a request body, and tests check that the master secret is in no log line and no response body.

**Why a key beside the cookie.** Browsers do not separate cookies by port, and Chromium sends every `*.localhost`
name to loopback. Another local server (a container with a published loopback port, or another account's
process) that the signed-in browser opens as `oriel.localhost:<its port>` receives the cookie in its requests
and could replay it. The key lives in `localStorage`, which is separate per origin and so per port: that server
never sees it. The gate needs both. A WebSocket upgrade carries the key as a `Sec-WebSocket-Protocol` entry
`oriel.key.<key>`, since a browser cannot set other headers on an upgrade; the gate reads it there for upgrades
only (an `X-Oriel-Key` header, which only a non-browser client can put on an upgrade, is read first and passes
too), and a WebSocket route echoes its own protocol name, never the key entry. The viewer route
([viewers.md](viewers.md)) echoes `oriel.view.v1` and refuses an upgrade that doesn't offer it with 400. An
upgrade of a route that isn't a WebSocket route, once past the gate, is answered 101 and closed at once.

The cookie is named per port because the stable service (7690), the test container (7691) and `npm run dev`
(Vite on 5190) share one jar under `oriel.localhost`, each with its own secret. 400 days is Chrome's cap on a
cookie's lifetime.

## Both loopback addresses, and the link's check

Chromium resolves `*.localhost` to both `::1` and `127.0.0.1` and prefers `::1` (checked in WSL, headless
Chromium 1254). So Oriel listens on `127.0.0.1` and `::1` on the same port, checks the bound addresses after
listening, and refuses to start (exit 1, one line naming the port and the address) if it cannot bind either
(`server.ts` and `server/src/listen.ts`). `ORIEL_HOST` set keeps one binding, and anything but `127.0.0.1` or `::1` needs `ORIEL_CONTAINER=1` (the test container's `0.0.0.0`);
compose publishes the container on `127.0.0.1:7691` and `[::1]:7691`.

The stable service binds nothing itself (2026-12-11): `oriel.socket` holds both addresses and systemd passes the
sockets in (`LISTEN_PID`, `LISTEN_FDS`, read in `config.ts` and then unset). Oriel serves them only if each is
exactly `127.0.0.1` or `::1` on `ORIEL_PORT`; a wildcard, another port or a non-IP socket stops it with exit 1 and
one line naming the fd and the address, before anything is served on it (`listenOnInherited` in
`server/src/listen.ts`).

Before it prints, `npm run link` sends `GET /api/health` with a random `X-Oriel-Challenge` to `127.0.0.1:<port>`
and `[::1]:<port>` (Host `localhost:<port>`, which the Host check lets through for health). Oriel answers
`X-Oriel-Proof` = base64url(HMAC-SHA256(secret, "oriel-identity:" + challenge + ":" + public port + ":" +
address)) when the challenge is 16 to 128 base64url characters. The address is the one the connection arrived
on: `127.0.0.1` (an IPv4-mapped `::ffff:127.0.0.1` counts as it), `::1`, or `*` for any other (the test
container sees its own address). The port is `ORIEL_PUBLIC_PORT`, not the socket's, since the dev server sits
behind Vite's proxy. The link is printed only if every address that accepts a connection proves it for the
address and port the script dialled, and at least one does. So a process on the other address, or on another
port, that relays the challenge to Oriel gets back a proof naming Oriel's own address or port, and no link is
printed. Otherwise one line says what answered (or that Oriel isn't running). A wrong `--port` for the secret
read (`--port 5190` without `--dev`) fails the same way. `--dev` checks through Vite's port; `--test` reads the
container's secret, checks 7691 and is the only mode that accepts `*`.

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

**Rotating:** delete the file and restart Oriel. Every cookie and key stops working, including copies; run
`npm run link` for the new link. For the stable service, restart with `systemctl --user restart oriel`.

`npm run link` is the only command that prints a link: `--port N` (default 7690), `--dev` (5190, reads `secret-dev`), `--test`
(reads the container's secret with `docker compose exec`, port 7691). Each link works once and expires after
5 minutes; a browser signed in before brief 06 signs in once more. `service:install`, `service:update`
and `test:up` end with a line naming it. `ORIEL_SECRET_FILE` applies to it as to the server.

## Security headers

Every reply, errors and redirects included: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`
and a `Content-Security-Policy` of `default-src 'self'; script-src 'self' <hash>; style-src 'self'
'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none';
form-action 'self'`. The hash is the SHA-256 of the built `index.html`'s inline theme boot script, computed
at start, so scripts never get `'unsafe-inline'`. Styles allow inline because xterm.js adds style elements.

Two kinds of error are written below Fastify's reply and carry the headers too (`app.ts`): a path the router
cannot decode (400, with a fixed message that never repeats the path), and a request Node's HTTP parser refuses
(400, or 408 for a request too slow to arrive and 431 for headers too large, then the connection closes).

## The known limits

A process running as the owner can read the secret file, and so can sign in. The secret keeps out other
containers, web pages and other users, not the owner's own programs. Also:

- A used code can be replayed within its 5 minutes if the server restarted in between (seen nonces are in
  memory).
- A copied cookie and key together work until the secret is rotated, but the key never leaves Oriel's origin
  unless script runs in Oriel's page (the CSP allows only Oriel's own scripts).
- The stable service's port stays held while the service restarts, updates or crashes: systemd keeps
  `oriel.socket` bound, and a connection made in between waits for the new process. Nothing holds the port while
  that socket is not active: before `service:install` or after `service:remove`, while the user's systemd is not
  running, on an install from before 2026-12-11 until its next `service:update` moves it onto the socket, and while
  `oriel.socket` is stopped or failed. The dev server and the test container bind their own ports, so theirs are
  free whenever they are down. In any of those windows whatever binds the port is served the signed-in browser's
  requests. When a signed-in tab reloads or a new one opens, that process's page runs on Oriel's origin: it
  receives the cookie and reads the key from `localStorage`, and the two keep working against Oriel after it is
  back, until the secret is rotated. (Something that binds the port after the link's check and before the browser
  opens a link also gets its 5-minute code.) Rotating the secret is the remedy.
- Whether a Windows process can take the port on Windows' own loopback ahead of WSL's relay is untested (the
  owner's check).
- `npm run dev`: Vite binds `127.0.0.1` only, so `::1` on 5190 is not covered there.
- `npm run link -- --test` accepts a proof for `*`, so a process on the other loopback address of 7691 that
  relays the challenge to the container would pass its check.
