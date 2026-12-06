---
title: npm run service:rollback
created: 2026-12-06
status: open
---

`scripts/service.mjs` keeps the release before the live one in `app.prev`, but no command puts it back. Add
`npm run service:rollback`: swap `app.prev` and `app`, rewrite the unit, restart, print the status. From the
2026-12-06 review (improve, watch list).
