# 11 — Hold the stable service's port with systemd socket activation

**Depends on:** none (`scripts/service.mjs` from briefs 02 and 09, `server/src/listen.ts` from brief 06).
**Builder:** Opus 5.5.

## Before you start

Run `brief-board guide`. The repo's rules are in the root `CLAUDE.md`; the access model and its known limits are in
`corpus/wiki/access.md`.

## Context

While the stable service is down (a restart, `service:update`, a crash) its port is free, and a process that binds it
is served the signed-in browser's requests: its page runs on Oriel's origin, gets the cookie and reads the key from
`localStorage`, and both keep working until the secret is rotated (access.md, the known limits). From the 2026-12-06
security review, round 2, finding A (`corpus/todos/socket-activation.md`).

Today `server/src/server.ts:67` binds 127.0.0.1 through `app.listen` and `[::1]` through a side `net.Server` that
hands each connection to Fastify's `http.Server` (`server/src/listen.ts:26-47`). `scripts/oriel.service` is a plain
unit with `Environment=ORIEL_PORT=7690`; `scripts/service.mjs:66` writes only that unit, `install` enables and starts
it (`:81`), `update` restarts it (`:91`), `remove` disables it (`:114`).

Checked on 2026-12-11 (systemd 249 on this machine): `systemd-socket-activate` passes on only `TERM`, `PATH`, `USER`,
`HOME` and what `-E` sets, waits for the first connection, then execs the program in its own process, so
`LISTEN_PID` is the server's pid. Fastify 5.12.8's `app.listen` takes no `fd`, and without a `host` it becomes
`localhost` and binds the other loopback address itself, so the inherited path stays out of `app.listen`. Node starts
an `http.Server`'s request-timeout tracking on that server's own `listening` event, so the first inherited socket
goes to Fastify's `http.Server` itself (`app.server.listen({ fd })` after `app.ready()`).

### Calls made for this brief (2026-12-11)

All settled, none open. The controller's:

- **Two units.** `scripts/service.mjs` writes `oriel.socket` beside `oriel.service`: `ListenStream=127.0.0.1:<port>`
  and `ListenStream=[::1]:<port>` with the install's configured port (never a hard-coded 7690),
  `BindIPv6Only=ipv6-only`, `Accept=no`. The service unit gains `Requires=oriel.socket` and `After=oriel.socket`.
- **The commands.** `install` enables and starts the socket, then the service; `update` rewrites both units and, on
  an install without a socket, migrates (stop the service, enable and start the socket, start the service);
  `rollback` keeps the socket; `remove` stops and disables both and deletes both unit files. Reuse the script's
  helpers; no new dependency.
- **The server.** `server.ts` uses the inherited sockets when `LISTEN_PID` equals its own pid and `LISTEN_FDS` is set
  (fds 3 to 3+N-1), and binds as today otherwise (dev, tests, the test container). Every inherited socket serves the
  same app, WebSocket upgrades included. `LISTEN_PID`, `LISTEN_FDS` and `LISTEN_FDNAMES` are unset after reading, as
  `sd_listen_fds` does, so children don't inherit them. The after-listen check still runs against the inherited
  sockets and refuses to start when one is not a loopback address on the configured port.
- **Tests that fail on today's code:** the units' text and the install, update (migration) and remove call order
  with a fake `systemctl`, as brief 09's test does; the built server under `systemd-socket-activate` on a free port,
  answering HTTP and a WebSocket upgrade on 127.0.0.1 and `[::1]`, and refusing a socket that is not loopback.
- **access.md's known limit** about the free port is rewritten: what holds the port now, and what still does not.
- **Safety.** A stable service runs on this machine on 7690. No `service:*` command against the real install, no
  real `systemctl`, no port 7690, nothing read from the real data or config folders, never the stable secret. Every
  server a test starts is stopped by its own pid.

The builder's:

- **One `http.Server`.** Extra inherited sockets are served the way `[::1]` is today: a `net.Server` per socket hands
  each connection to Fastify's `http.Server`, so requests and upgrades go through one handler and one upgrade
  listener. No `serverFactory`, no second `http.Server`.
- **One port source.** The socket's port comes from the `Environment=ORIEL_PORT=` line of `scripts/oriel.service`,
  so the two units cannot disagree; the script stops if the line is missing.
- **The check.** Each inherited socket must be bound to exactly `127.0.0.1` or `::1` (`LOOPBACK_HOSTS`, not the
  configured hosts, which the test container sets to `0.0.0.0`) on `ORIEL_PORT`, whatever the fd order; a wildcard,
  another port or a unix socket is refused. A refused first socket is closed at once, before Fastify's close runs.
- **Migration** is detected by `oriel.socket` missing from the unit folder before the units are written.
- **`remove`** passes both units to one `disable --now` call, so a connection cannot start the service again between
  two calls; an install without a socket passes the service alone (a missing unit would fail the call).
- **`rollback`** writes both units (a rollback on an install from before this brief also gets a working pair) and
  keeps brief 09's calls.
- **Tests.** `scripts/service.test.ts` runs a copy of `scripts/` in a temp checkout with a fake `npm` beside the fake
  `systemctl`, so `clean`, `build` and `npm ci` never touch the repo. The server test runs `tsc -b server` first, so
  `server/dist` is the code under test, then starts `server/dist/server.js` under `systemd-socket-activate` with every
  setting passed by `-E` and `HOME` in a temp folder.

**Known limit:** right after the update that migrates, `app.prev` is a release from before this brief. It binds the
port itself, so a `service:rollback` to it fails to start while the socket holds the port; a second
`service:rollback` goes forward again. Raised as a question for the owner on the end move.

## Files you OWN

- `scripts/service.mjs`, `scripts/oriel.service`, `scripts/oriel.socket` (new), `scripts/service.test.ts`
- `server/src/server.ts`, `server/src/listen.ts`, `server/src/listen.test.ts`, `server/src/socket-activation.test.ts`
  (new)
- `corpus/wiki/access.md`, `corpus/wiki/architecture.md` (the stable row), `corpus/todos/socket-activation.md`, this
  brief, `corpus/log.md`, `corpus/wiki/status.md`

## Files you must NOT touch

- `server/src/testing/`, `server/src/plugins/access*.ts` and their tests.
- Brief 09's three rollback cases in `scripts/service.test.ts` keep their assertions.

## What to do

1. Write the tests and run them against today's code: the service cases (unit text with a port other than 7690,
   install, update with and without a socket, remove with and without one), the `LISTEN_*` reading in
   `listen.test.ts`, and `socket-activation.test.ts` (HTTP and an upgrade on each address; a wildcard and a wrong
   port refused with exit 1 and no answer). Note which fail.
2. Add `scripts/oriel.socket`, the two lines in `scripts/oriel.service`, and the socket handling in each action.
3. Add the inherited-socket path to `listen.ts` and `server.ts`.
4. Rewrite access.md's known limit and the stable row in architecture.md.

## Acceptance

- `npx vitest run scripts/service.test.ts server/src/listen.test.ts server/src/socket-activation.test.ts` passes; the
  new cases failed before steps 2 and 3, and the rollback cases pass unchanged.
- `npx vitest run server/src/plugins/access.test.ts server/src/plugins/access-target.test.ts
  server/src/plugins/access-flags.test.ts` passes.
- `npm run check` exits 0, run once at the end.

## Owner steps

Run `npm run service:update`; it moves the service onto the socket. `systemctl --user status oriel.socket
oriel.service` shows both active. Run `systemctl --user restart oriel` and, during it, `ss -ltn` still lists the port
on `127.0.0.1` and `[::1]`. Afterwards `curl http://127.0.0.1:7690/api/health` and `curl 'http://[::1]:7690/api/health'`
answer, and the page, sign-in (`npm run link`) and a terminal work at `http://oriel.localhost:7690/`.

## Outcome (2026-12-11)

`scripts/service.mjs` writes `oriel.socket` from the new `scripts/oriel.socket` template beside `oriel.service`, on the
port of the service unit's `Environment=ORIEL_PORT=` line; the service unit requires the socket and starts after it.
`install` starts the socket, then the service; `update` restarts the service, or on an install without the socket
stops it, enables and starts the socket, then starts it; `rollback` rewrites both units and keeps brief 09's calls;
`remove` disables both in one call and deletes both units. The server takes the sockets when `LISTEN_PID` names it:
the first goes to Fastify's `http.Server` (`app.server.listen({ fd })` after `app.ready()`), the others hand their
connections to it. Each must be `127.0.0.1` or `::1` on `ORIEL_PORT`, or it is closed and the server exits 1 naming
the fd and the address.

Not as written: the `LISTEN_*` reading (`takeInheritedSockets`) and its tests are in `server/src/config.ts` and
`config.test.ts`, not `listen.ts`, because house-style's `n/no-process-env` allows the environment only there; the fd
`listen` call is passed in from `server.ts` (`Adopt`), as `bind` is, because check-structure's rule 1 keeps every
`listen()` in `server.ts`; `knip.config.js` lists `systemd-socket-activate` under `ignoreBinaries` (knip flags a
binary no npm package provides); `corpus/index.md` was regenerated for access.md's summary. One more test: a second
socket on another port is refused as fd 4.

Tests: `scripts/service.test.ts` (5 new cases on a copy of the scripts in a temp checkout with a fake `npm` and
`systemctl`; the 4 socket cases failed on the old script, the remove-without-socket control passed); 3 cases for
`takeInheritedSockets` in `config.test.ts` (failed: no such export); `server/src/socket-activation.test.ts` builds
the server with `tsc -b server` and runs it under `systemd-socket-activate` on free ports (HTTP and an upgrade on
both addresses; a wildcard, a wrong port and a later wrong socket refused; the first three failed on the old
server). The three access test files pass unchanged. Commits 5256850, 46e5127, a41d4f9, de95ac0, 5f5e097.
`npm run check` exit 0. Owner test: `npm run service:update`, both units active, the port held during a restart, the
page, sign-in and a terminal afterwards. Known limit: the first `service:rollback` after the migrating update goes
to a release that binds the port itself and fails to start; a second one goes forward (a question for the owner on
the board).

## Addendum (2026-12-11, the controller's follow-ups)

- **Rollback across the migration** (the board's question 1, ruled by the controller as a technical call):
  install and update write `release.json` (`{ "inheritedSockets": true }`) into each release they stage, and
  `service:rollback` refuses with exit 1, changing nothing, when `app.prev` lacks it, saying to run
  `service:update` once more first. The new rollback case and the marker check in the install case failed on the
  script before the change; brief 09's swap case now gives both releases the marker. Commit cb58026.
- **No tool, no test:** `socket-activation.test.ts` skips, hooks included, when `systemd-socket-activate` is not on
  `PATH` (checked with `PATH` holding only Node's folder: 4 skipped, exit 0). Commit 4a9c8ab.
- `npm run check` exit 0 (432 tests) after both. Owner test: right after the migrating update `service:rollback`
  refuses; after a second update it rolls back and forward again.
