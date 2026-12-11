# Oriel

Rex as a web app: a Node server in WSL (a systemd user service for the stable version, Docker for test
builds) that talks to the Rex server over its unix socket, and a React page you open in the Windows
browser on the same machine. A fork of lexlapax/rweb, being rewritten in TypeScript. Read
[corpus/index.md](corpus/index.md) first.

## Where things are

- `shared/`, `server/`, `web/`: the TypeScript code (`@oriel/shared`, `@oriel/server`, `@oriel/web`).
- Upstream's Zig bridge, its browser code and notes were removed on 2026-12-06; the git tag
  `upstream-reference` keeps them (`git show upstream-reference:<path>`, see
  [corpus/wiki/upstream.md](corpus/wiki/upstream.md)).
- `design/logo/`: the logo's source grid and renders (sprite-gen pixel-draw).
- `corpus/`: the wiki and the briefs.

## Commands

- `npm run dev`: the server on 7692 and Vite on 5190 (it proxies `/api`), beside the stable service and the
  test container, with its own secret file (`secret-dev` beside the stable one).
- `npm run check`: typecheck, lint, format, conventions, tests; run once after the last change.
  `npm run check:fast` is the typecheck and a lint of the changed files.
- `npm run build`, then `npm start`: the built page served by the server on `ORIEL_PORT` (default 7690),
  at `http://oriel.localhost:<port>/`. `npm run clean` empties the three `dist/` folders; the service
  scripts run it before they build, so a release never carries output whose source is gone.
- `npm run link` (`--dev`, `--test`, `--port N`): prints the one-time sign-in link (it works once, for 5 minutes) after checking who answers; the only command that prints one.
  Set `ORIEL_SECRET_FILE` to a temp file for any server or test you run yourself, never the owner's secret.
- `npm run service:install`, `service:update`, `service:rollback`, `service:remove`: the stable systemd user service.
  `service:rollback` swaps the live release with the one before it (a second one goes forward again).
- `npm run test:up`, `test:down`: a test build as a Docker container on 127.0.0.1:7691 and [::1]:7691.
- `npm run house-style:sync`: refreshes `vendor/house-style/`; never edit that copy by hand.

The workspaces, ports and settings are in [corpus/wiki/architecture.md](corpus/wiki/architecture.md).

## Hard rules

- **No secrets.** Never write a key, token or password into the corpus or the repo.
- **Public repo.** No machine paths, no account names, no domains in anything committed.
- **No CI.** Don't add GitHub Actions, runners or other GitHub-specific automation.
- **Builders commit locally.** Pushing is the controller's job, after a secret scan.
- **Rex is the owner's working multiplexer.** Tests and spikes use only sessions they create, labelled
  `oriel-test-`, and close them when done. Never type into, resize, rename or close any other session.
- **Local only.** Oriel listens on `127.0.0.1` and `::1` only (the stable service on 7690, a test container on
  7691), checks Host and Origin, and never opens a Rex listener of its own. Never restart Rex. The one exception
  is inside the test container, where `ORIEL_CONTAINER=1` lets it listen on `0.0.0.0` and compose publishes
  that on loopback only; `config.ts` refuses any other address without it.
- **English** in everything written into the repo.

## brief-board

Brief progress goes on brief-board. Run `brief-board guide` before you
start or resume a brief, and follow it.
