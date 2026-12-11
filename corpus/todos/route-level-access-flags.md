---
title: Mark open routes on the routes instead of in the access gate
created: 2026-12-07
status: promoted
---

The access gate (`server/src/plugins/access.ts`) keeps its own table of the routes that need no sign-in:
`GET`/`HEAD`/`POST /api/session` and `GET`/`HEAD /api/health`, the health probe a second time in the
loopback-Host branch. Every new open or probe route means editing the shared gate, and the exemption sits far
from the route it exempts.

The 2026-12-07 simplify review suggested putting the exemption on the routes themselves, for example
`config: { access: "open" }` on the session and health routes plus a probe flag on health, and having the gate
read `request.routeOptions.config`. Fastify copies a route's config into its automatic `HEAD` route, and the 404
handler carries no config, so unknown paths stay gated. The router's match would decide the exemption, as
`routeOptions.url` does today. A prefix-scoped `/api` plugin is not a substitute: it would miss `/API/x` and
`/%41PI/x`.

It was left out of that review's fixes because it reshapes the gate after the last security round. Do it with a
security check of its own: the access-target and access tests, plus the bypass cases in access.md, must pass
unchanged.

Promoted on 2026-12-11 to [brief 10](../briefs/todo/10-route-level-access-flags.md).
