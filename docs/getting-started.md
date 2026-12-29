# Getting started

## Prerequisites

- Node 26 (`.nvmrc` pins 26.15.0) and npm 11.21.3 or later, which comes with it.
- A Rex server running under your own user. [Rex's site](https://www.superlogical.com/rex) has the install steps; `rex ls` should answer.
- For the stable service: a Linux with systemd user services. Oriel is built for WSL, the Windows Subsystem for Linux, with the page opened in a Windows browser.
- For the test build: Docker.

## Install

```bash
npm install
```

## Run

There are three ways to run Oriel. They use different ports, so all three can run at once.

| Way | Port | Command | Sign-in link |
|---|---|---|---|
| Development | 5190 (page), 7692 (server) | `npm run dev` | `npm run link -- --dev` |
| Stable service | 7690 | `npm run service:install` | `npm run link` |
| Docker test build | 7691 | `npm run test:up` | `npm run link -- --test` |

The link opens `http://oriel.localhost:<port>/`, works once and expires after five minutes. Print a new one when you need it.

To serve the built page without the service, run `npm run build` and then `npm start`; it listens on `ORIEL_PORT`, 7690 by default.

`npm run service:update` puts a new build in the stable service, `service:rollback` swaps it with the release before it, and `service:remove` takes the service away. `npm run test:down` stops the Docker build.

## Settings

All are optional.

| Variable | Default | Purpose |
|---|---|---|
| `ORIEL_PORT` | `7690` | The port the server listens on |
| `ORIEL_HOST` | both loopback addresses | `127.0.0.1` or `::1` to listen on one of them |
| `ORIEL_PUBLIC_PORT` | same as `ORIEL_PORT` | The port the browser sees, when something sits in front |
| `ORIEL_SECRET_FILE` | `oriel/secret` in your config folder | Where the sign-in secret is kept. Oriel makes the file at first start; never share it |
| `ORIEL_FOLDERS_FILE` | `oriel/folders` in your config folder | Your list of folders, below. Oriel only reads it |
| `REX_SOCKET` | `$XDG_RUNTIME_DIR/rex/server.sock` | Rex's unix socket |

Your config folder is `$XDG_CONFIG_HOME`, or `~/.config` when that isn't set.

### Folders

Oriel can make a session for a folder: the session takes the folder's name, and its first shell and its new tabs and panes start there. The page has no button for this yet. To list your folders, write one path a line in `~/.config/oriel/folders`:

```text
# a line that begins with # is a comment
~/code/atlas
/srv/borealis
```

A path begins with `/` or `~/`. Oriel skips every other line, and a path with `.` or `..` in it. When two folders have the same name, the first one gets the session. A change to the file needs no restart.

## Test, lint, typecheck

```bash
npm run check         # typecheck, lint, format, conventions, tests
npm run check:fast    # typecheck, and lint on the changed files
npm run test:rex      # against your real Rex; makes its own sessions and closes them
```

## Common problems

- **Oriel stops at start because it can't bind `::1`.** The machine has no IPv6 loopback. Set `ORIEL_HOST=127.0.0.1`.
- **The page says Rex is not ready.** Check that `rex ls` answers for the same user, and that `REX_SOCKET` points at its socket.
- **The page asks for a link.** The cookie belongs to one port, so each of the three ways needs its own link.
