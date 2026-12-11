# 10 — Mark open routes on the routes instead of in the access gate

**Depends on:** none (the gate from briefs 05 and 06, `server/src/plugins/access.ts`).
**Builder:** Opus 5.5.

## Before you start

Run `brief-board guide`. The repo's rules are in the root `CLAUDE.md`; how the gate works is in
`corpus/wiki/access.md`.

## Context

The access gate keeps its own table of the routes that need no sign-in. `server/src/plugins/access.ts:14-15`
names `/api/health` and `/api/session`, lines 46-49 open `GET`/`HEAD`/`POST /api/session` and `GET`/`HEAD
/api/health`, and line 34 lets the health probe through a second time in the loopback-Host branch. Every new open
or probe route means editing the shared gate, and the exemption sits far from the route it exempts
(`server/src/features/health/routes.ts:13`, `server/src/features/session/routes.ts:14` and `:26`). From the
2026-12-07 simplify review (`corpus/todos/route-level-access-flags.md`), left out of that review's fixes because it
reshapes the gate after the last security round.

Fastify copies a route's `config` into its automatic `HEAD` route, and the 404 handler carries no such config, so
the router's match decides the exemption, as `routeOptions.url` does today. Checked on 2026-12-11 (Fastify
5.12.8): the shorthand route methods infer their config type from the literal, so `config: { acess: "open" }`
compiles even with `FastifyContextConfig` augmented; `satisfies FastifyContextConfig` on the literal makes a
misspelt key fail typecheck. A wrong value (`access: "opne"`) and a misspelt read in the gate fail without it.

### Calls made for this brief (2026-12-11)

All settled, none open. The controller's:

- **Flags on the routes.** Each open route carries `config: { access: "open" }`; the health route also carries
  `probe: true`, the flag the loopback-Host branch reads. The gate reads `request.routeOptions.config` and keeps no
  table of paths.
- **Typed.** The flags are typed with a `FastifyContextConfig` module augmentation, so a misspelt flag fails
  typecheck. (The builder's addition from the check above: each route's literal carries
  `satisfies FastifyContextConfig`.)
- **Still gated:** unmatched requests (the 404 handler, no route config), and case and encoding variants
  (`/API/session`, `/%41PI/session`). No prefix-scoped `/api` plugin: it would miss those variants.
- **Security net.** `access.test.ts`, `access-target.test.ts` and every bypass case in `access.md` pass with their
  files unchanged. New tests go in a new file, and fail on today's code where they can: a test route marked open is
  reachable signed out, an unmarked one is gated, the automatic `HEAD` of an open `GET` is open while an unknown
  path stays 401.
- **Safety.** A stable service runs on this machine on 7690. No `service:*` command, no `systemctl`, no port 7690,
  nothing read from the real data or config folders. Tests use the repo's test setup only.

The builder's, for the gate: a probe needs `access: "open"` as well as `probe: true`, and a read method, so a
probe flag alone, or on a `POST`, fails closed. The order stays Host, Origin, then the cookie and key.

## Files you OWN

- `server/src/plugins/access.ts`, `server/src/plugins/access-flags.test.ts` (new)
- `server/src/features/health/routes.ts`, `server/src/features/session/routes.ts`
- `corpus/wiki/access.md`, `corpus/todos/route-level-access-flags.md`, this brief, `corpus/log.md`,
  `corpus/wiki/status.md`

## Files you must NOT touch

- `server/src/plugins/access.test.ts`, `server/src/plugins/access-target.test.ts`, `server/src/testing/`

## What to do

1. Write `access-flags.test.ts` on `buildTestApp` with test routes of its own, and run it against today's gate:
   note which cases fail (the new behaviour) and which pass (the controls). Cases: an open `GET` and its `HEAD`
   answer signed out; an unmarked route and `GET`/`HEAD` of an unknown `/api` path answer 401; an open `POST`
   answers with the Origin and 403 without it; a misspelt flag leaves its route gated; an open route without
   `probe` gets 421 on `127.0.0.1`, an open probe answers `GET` and `HEAD` there, and a probe `POST` gets 421;
   `/API/session` and `/%41PI/session` answer 401.
2. Add the augmentation in `access.ts`, read the flags in the gate, drop the path constants, and mark the health
   and session routes.
3. Rewrite the parts of `access.md` that describe the table.

## Acceptance

- `npx vitest run server/src/plugins/access-flags.test.ts` passes; the open-route cases failed before step 2.
- `access.test.ts` and `access-target.test.ts` pass, with `git diff` showing no change to either.
- `npm run check` exits 0, run once at the end.

## Owner steps

After the next `npm run service:update`: signed out, the page shows the sign-in screen and `/api/*` calls are
refused; a link from `npm run link` signs in; `npm run link` itself still finds Oriel through the health probe.

## Outcome (2026-12-11)

The session routes (`GET`, its automatic `HEAD`, and `POST /api/session`) carry `config: { access: "open" }`, and
`GET /api/health` carries `probe: true` beside it. The gate reads `request.routeOptions.config` and keeps no table of
paths; a probe needs the open flag and a GET or HEAD, so a probe flag alone or on a POST opens nothing. The flags are
typed by augmenting `FastifyContextConfig` in `access.ts`, and each route's literal is checked with
`satisfies FastifyContextConfig` (Fastify infers the config type from the literal, so a misspelt key compiled
without it; a misspelt key leaves the route gated). `server/src/plugins/access-flags.test.ts` (new, 11 cases): the
5 open and probe cases failed on the table-based gate, the 6 controls passed. `access.test.ts`,
`access-target.test.ts` and `server/src/testing/` are unchanged and pass. Commits 3b00095, a8426df, cde1a1d.
`npm run check` exit 0. Owner test: after the next `service:update`, the page signed out, a sign-in link, the health
probe.
