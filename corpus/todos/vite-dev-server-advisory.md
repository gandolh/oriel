---
title: Vite 8.3.5 has a critical dev-server advisory
created: 2026-12-18
status: promoted
---

**Promoted on 2026-12-20 to [brief 26](../briefs/todo/26-security-update-vite-8-4-4.md).**

Seen in brief 24 (2026-12-18), present before it: `npm audit` reports GHSA-p4f5-76q4-ffq7 (critical) for
`vite` 8.3.0 to 8.3.6, a development server reachable over the network that permits remote code execution. Oriel
pins `vite` at 8.3.5 in `web/package.json`; `@vitejs/plugin-react` brings 8.4.1 beside it, outside the range. The
fix is 8.4.4. Oriel's dev server listens on loopback only (`web/vite.config.ts`); whether that is enough against this
advisory hasn't been checked. Only `npm run dev` runs it; the stable service and the test container serve
the built page and never start Vite.

Next step: a brief like 16 (security updates) that pins `vite` at 8.4.4 or later, rebuilds, runs `npm run check` and
compares the build's JS size, so the ui-sdk trial's numbers stay comparable.
