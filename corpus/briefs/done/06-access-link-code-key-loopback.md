# 06 — Access: a one-time link code, a per-origin key, both loopback addresses

## Context

Brief 05 built the sign-in: `npm run link` prints `http://oriel.localhost:<port>/#token=<the secret>`, the
page trades the token for a host-only HttpOnly cookie, and every `/api` request needs that cookie
([access.md](../../wiki/access.md)). The security review of 2026-12-06 found three holes in it, all
reproduced:

- **The cookie reaches other local servers.** Cookies are not separated by port, and Chromium sends every
  `*.localhost` name to loopback. A container with a published loopback port (or another Windows
  account's process) only needs the signed-in browser to open `oriel.localhost:<its port>` once, for
  example by a redirect from its own web UI: that page's same-origin fetch and favicon request carry
  `oriel_<Oriel's port>`, and replaying the value with the right Host and Origin passes the gate. Sign-out
  clears only the browser's copy, so the copied value keeps working until the secret file is rotated.
  The 2026-12-06 decision assumed "no other local server gets the cookie"; that is false.
- **The link carries the master secret.** Chromium keeps it in History and session-restore files after
  `replaceState`, and whoever answers on the port when the owner opens the link reads it.
- **Something else can answer on the port.** Oriel binds `127.0.0.1` only. Chromium resolves
  `*.localhost` to both `::1` and `127.0.0.1` and **prefers `::1`**: the controller checked on 2026-12-06
  in WSL (headless Chromium 1254) that with one listener on `[::1]:7694` and another on
  `127.0.0.1:7694`, `http://oriel.localhost:7694/` loads from `::1`. In WSL, `localhost` resolves to
  `127.0.0.1` only (`getent ahosts localhost`), so Fastify's `host: "localhost"` would not bind `::1`, and
  Fastify ignores a failed secondary binding anyway (`multipleBindings` in fastify/lib/server.js).

Nothing reaches Rex through `/api` yet; the viewers brief (07) adds the first such routes, so this lands first.

The owner's flow stays the same: run `npm run link`, open the link once per browser profile, stay signed
in across restarts and `service:update`. Two things change for them: the link works once and expires
after 5 minutes, and a browser signed in before this brief signs in once more.

Read `corpus/wiki/access.md` and `corpus/wiki/architecture.md` first. Follow the code-structure skill.

## Files you OWN

- `server/src/plugins/access.ts`, `server/src/features/session/`, `server/src/features/health/`,
  `server/src/lib/credentials.ts`, `server/src/config.ts`, `server/src/server.ts`, `server/src/app.ts`,
  `server/src/testing/`
- `shared/src/api.ts`
- `web/src/features/access/`, `web/src/lib/api.ts`
- `server/src/plugins/page.ts`, `server/src/plugins/errors.ts`, `server/src/domain/rex/client.ts` (the socket URL only)
- `scripts/link.mjs`, `scripts/secret-file.mjs`, `compose.yaml`
- `corpus/wiki/access.md`, `corpus/wiki/architecture.md`, `CLAUDE.md` (Commands, the "Local only" rule),
  `.claude/rules/server.md` (the loopback line)

## Files you must NOT touch

- `server/src/domain/` (Rex, streams and mirror) apart from the socket URL above, `design/`, `corpus/wiki/decisions.md` (the controller
  wrote the revisit), `corpus/log.md`

## What to do

1. **Both loopback addresses.** Oriel listens on `127.0.0.1` and `::1`, on the same port, and refuses to
   start (exit non-zero, one plain line naming the port and the address) if it can't bind either. Fastify
   binds `::1` only through an explicit second listen or an equivalent; check the bound addresses after
   listening rather than trusting `host: "localhost"`. `ORIEL_HOST` set (the test container's `0.0.0.0`)
   keeps today's single binding. A test holds `[::1]:<port>` first and shows the server refuses to start.
2. **The test container** publishes `[::1]:7691` as well as `127.0.0.1:7691` if Docker Desktop accepts it;
   the controller checks with `npm run test:up` (you can't run docker). If it doesn't, the controller
   records that limit.
3. **A one-time link code.** `npm run link` no longer prints the secret. It prints
   `http://oriel.localhost:<port>/#code=<payload>.<mac>`, where payload is base64url of
   `<expiry unix seconds>:<16 random bytes, base64url>`, expiry is now + 5 minutes, and mac is
   base64url(HMAC-SHA256(secret, "oriel-link:" + payload)). The server accepts a code once: a valid MAC
   (constant time), an expiry in the future and at most 5 minutes plus 30 seconds ahead, and a nonce it
   hasn't seen (seen nonces kept in memory until they expire). `POST /api/session` takes `{ code }`; the
   `{ token }` form is removed, and nothing in the browser ever handles the master secret again. An old
   `#token=` link is dropped from the address and shows the refused-link message.
4. **A per-origin key alongside the cookie.** A successful exchange sets the same cookie as today and
   answers `{ key }`, key = base64url(HMAC-SHA256(secret, "oriel-key")). The page keeps it in
   `localStorage` (separate per origin, so per port, which a cookie is not) and sends it as `X-Oriel-Key`
   on every `/api` call. The gate needs both the cookie and the key (constant time each) on every
   protected route; `GET /api/session` answers `{ signedIn }` from both. A WebSocket upgrade carries the
   key as a `Sec-WebSocket-Protocol` entry `oriel.key.<key>` (browsers can't set other headers on an
   upgrade; base64url characters are valid protocol tokens); the gate accepts it there for upgrades only.
   No WebSocket route exists yet, so a test registers one, and the viewers brief echoes its own protocol
   name. Sign-out clears the cookie and the page removes the key.
5. **The link checks who answers.** Before printing, `npm run link` sends `GET /api/health` with a random
   `X-Oriel-Challenge` to `127.0.0.1:<port>` and to `[::1]:<port>` (Host `localhost:<port>`, which the
   Host check already lets through for health; use node:http, since fetch can't set Host). The server
   answers `X-Oriel-Proof` = base64url(HMAC-SHA256(secret, "oriel-identity:" + challenge)) when the
   challenge is 16 to 128 base64url characters. The link is printed only if every address that accepts
   a connection proves it, and at least one does; otherwise one plain line says what answered and no link
   is printed. `--dev` checks through Vite's port the same way (Vite proxies `/api`). `--test` reads the
   container's secret as today and checks 7691.
6. **The page** keeps brief 05's behaviour otherwise, including the `hashchange` handling and the
   refused-link message added in the 2026-12-06 fixes (`link-refused` in `useAccess`): a `#code=` in the address is posted, then dropped
   from the address whatever the answer.
7. **Two leftovers from the 2026-12-06 fixes.** `server/src/plugins/page.ts`'s not-found handler still
   decides "is this /api" from the raw URL, so `/%61pi/nothing` with the cookie gets the page instead of a
   404 body: decide it the way the gate does. Fastify's router answers a target it can't decode with 400
   before any hook runs, without the security headers or the `{ code, message }` body: route those through
   the errors plugin (Fastify's `frameworkErrors` option or an equivalent) so every reply has them.
   (`npm run link -- --port 5190` without `--dev` reads the stable secret; the identity check in item 5
   refuses that mismatch, so name it in the error line.) `RexClient.connect` throws at startup when the
   `REX_SOCKET` path holds a space or `#`: `config.ts` refuses such a path with one plain line, or the URL is
   built so those characters work (a test either way).
8. **`corpus/wiki/access.md`:** rewrite for the code, the key, both addresses and the link's check, with
   the known limits: (a) a used code can be replayed within its 5 minutes if the server restarted in
   between (seen nonces are in memory); (b) a copied cookie and key together work until the secret is
   rotated, but the key never leaves Oriel's origin unless script runs in Oriel's page (the CSP allows only
   Oriel's own scripts); (c) while Oriel is down its port is free, and something that binds it after the
   link's check and before the browser opens the link gets one 5-minute code; (d) whether a Windows
   process can take the port on Windows' own loopback ahead of WSL's relay is untested (the owner's check).
   Update `CLAUDE.md` ("Local only": `127.0.0.1` and `::1`) and `.claude/rules/server.md` to match.

## Acceptance

- `npm run check` passes, with tests for: a code accepted once and refused the second time; an expired
  code, a code too far in the future, a bad MAC and a malformed code refused with 401; the old `{ token }`
  form refused; the exchange answering a key and the cookie with brief 05's attributes; a protected route
  refused with the cookie only, with the key only, and allowed with both; an upgrade with the key as a
  protocol entry and the cookie allowed, without the entry refused; `GET /api/session` false with the
  cookie only; the identity proof present for a valid challenge and absent otherwise; the server refusing
  to start when `[::1]:<port>` is taken; the master secret in no log line and no response body. Gate tests
  for request targets use the listening helper and raw sockets (`.claude/rules/server.md`).
- `scripts/link.mjs`: on a spare port (7693-7699, `ORIEL_SECRET_FILE` in a temp folder) it prints a code
  link for a running Oriel; with a plain listener on `[::1]:<port>` and Oriel stopped it prints no link and
  says what answered; with nothing listening it says Oriel isn't running.
- In headless Chromium against a built server on a spare port with a temp secret: the printed link signs
  in and leaves no fragment; opening the same link again in a fresh profile shows the refused-link
  message; reloading the signed-in tab stays signed in; a second listener on another port opened as
  `oriel.localhost:<its port>` receives the cookie but its replay of that cookie with the right Host and
  Origin to a protected test route gets 401.
- `bash corpus/lint.sh` passes. The controller then checks the test container (`test:up`, the `[::1]`
  publish, sign-in with `npm run link -- --test`, `down -v`) and, after `service:update`, only the
  refusals on the stable service; the owner signs in once more with `npm run link`.

## Outcome

Built 2026-12-06 (commits 246b983, c453661, 3997503, 6471a3b). See [access.md](../../wiki/access.md).

- Server: `credentials.ts` makes and redeems the code (nonces in memory), holds the key and the identity
  proof; the gate needs cookie and key (upgrade: header or `oriel.key.<key>` protocol entry); `POST /api/session`
  takes `{ code }` and answers `{ key }`; health answers `X-Oriel-Proof`; `server.ts` binds `127.0.0.1` and
  `::1` (extra address through `server/src/listen.ts`, which takes the bind function so only `server.ts` calls
  `listen()`, as check-structure rule 1 demands) and exits 1 with a line naming port and address if either fails.
- Leftovers: `page.ts` decides "is API" like the gate; undecodable targets answer `{ code, message }` with the
  security headers through `frameworkErrors`; `config.ts` refuses a `REX_SOCKET` holding whitespace, `#`, `?` or `:`.
- Page: `#code=` is posted then dropped; `#token=` is dropped and shows the refused message; the key is kept in
  `localStorage` and sent as `X-Oriel-Key`.
- `isApiPath` now means `/api` or `/api/...` (it was any path starting `/api`, so `/apple` was gated).
- Not built: no screen calls `signOut` (it exists in `web/src/lib/api.ts`, flagged unused by knip like the
  domain exports); Vite still binds `127.0.0.1` only.
- Checks: `npm run check` passes; headless Chromium against a built server on 7693 with a temp secret: link signs
  in, no fragment, reload stays signed in, same link in a fresh profile shows the refused message, a listener on
  7698 received the cookie and the cookie-only replay got 401 (with the key, 404). `npm run link` printed a link
  for a running Oriel, said Oriel isn't running on a free port, and printed nothing with a plain `[::1]` listener.
- Controller still checks: `npm run test:up` with the `[::1]:7691` publish, `npm run link -- --test`, `down -v`;
  after `service:update` the refusals on the stable service; the owner signs in once more.
