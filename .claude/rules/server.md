---
paths:
  - "server/src/**"
  - "shared/src/**"
---

# The server (`server/src`, `shared/src`)

- Read the `code-structure` skill and [architecture](../../corpus/wiki/architecture.md) before you add or
  move a route or a module.
- `server.ts` listens and `app.ts` builds; `config.ts` is the only reader of `process.env`. A feature is
  `server/src/features/<name>/`, used through its `index.ts`; its routes are a `FastifyPluginAsyncZod`
  taking its dependencies as options.
- Every route declares its schemas, from `shared/` when the page imports them. No handler parses request
  input. Errors are `{ code, message }`, thrown as `ApiError` and sent by `plugins/errors.ts`.
- Tests build the app with `buildTestApp` (`server/src/testing/buildTestApp.ts`) and use `inject()`. Request
  target and upgrade handling are the exception: `inject()` rewrites the URL, so those tests start the app
  with `listenTestApp` and write the request bytes with `rawRequest` (both in `server/src/testing/`).
- Oriel listens on `127.0.0.1` and `::1` only and never opens a Rex listener of its own. `config.ts` refuses
  another `ORIEL_HOST` unless `ORIEL_CONTAINER=1`, which only the test container sets (`0.0.0.0` inside it,
  published on loopback by compose).
- `npm run check:conventions` runs `check-structure` and dependency-cruiser over these folders.
- `scripts/link.mjs` loads `server/src/lib/signing.ts` and `server/src/lib/loopback.ts` as source (Node strips the
  types), so those two files import only `node:` builtins: no relative imports, no `@oriel/shared`.
