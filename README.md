# Oriel

A web app for the [Rex](https://www.superlogical.com/rex) terminal multiplexer, for people who run Rex on Linux and want their sessions in a browser tab on the same machine. Rex keeps terminal sessions running on a server and has apps for the Mac, Windows and the iPhone; on Linux it has only the server and the `rex` command.

<p align="center">
  <img src="docs/images/hero.webp" width="100%" alt="Oriel in dark mode: a sidebar with four sessions named garden, tests, docs and watering and a form to make another; the garden session's terminal with coloured output and a prompt; four small pixel characters on a strip under it, one with a speech bubble and one holding a flag; and a message box at the bottom">
</p>

**Status:** Early, used by its owner on one machine. Sessions, live terminals, status, the message box and pictures in the terminal work. Tabs, split panes, renaming and closing sessions from the page are not built yet. Oriel is not affiliated with Superlogical.

## What it does

- Lists Rex's sessions and shows the chosen one live in the page, with its history. Typing, the mouse, the wheel, copy and paste reach the program in the terminal.
- Shows what each session is doing. A program that reports its state to Rex, as Claude Code does, is marked as working, waiting for you, finished or failed.
- Gives each session a small pixel character that walks along the bottom of the page and carries that mark. Click one to open its session, or switch them off.
- Has a message box that sends a command, or several lines, in one go.
- Draws the Kitty pictures programs print, which Rex passes on.

Use it when Rex runs on Linux or in WSL and you want to see its sessions without a Mac, Windows or iPhone app. It serves one machine only: it listens on loopback, needs a one-time link to sign in, and has no phone view and no remote access.

## Screenshots

| The message box, in light mode |
|---|
| ![Oriel in light mode with the tests session open: passing test output in the terminal, the four characters on the strip, and "node --test" typed into the message box](docs/images/message-box.webp) |

## How it works

`server/` is a Fastify server that connects to Rex's unix socket as your user. It keeps a copy of each open terminal in a libghostty instance compiled to WebAssembly, so a page that connects gets the whole screen first and then every byte after it. `web/` is a React page that draws the terminal with xterm.js and gets the session list and statuses over a second socket. `shared/` holds the zod schemas both sides use. More in [docs/architecture.md](docs/architecture.md).

## Run it locally

Requires Node 26 with npm 11.21.3 or later, and a Rex server running under your own user (checked with Rex 1.0.1).

```bash
npm install
npm run dev              # the server on 7692, the page on 5190
npm run link -- --dev    # in a second terminal: prints the sign-in link
```

Open the link it prints. It works once, for five minutes. Running it as a service, the Docker test build, settings and tests: [docs/getting-started.md](docs/getting-started.md).

Oriel can make a session for a folder, though the page has no button for it yet. List your folders in `~/.config/oriel/folders`, one path a line, such as `~/code/atlas`; the rules are in [docs/getting-started.md](docs/getting-started.md#folders).

## Project layout

| Path | What lives there |
|---|---|
| `server` | The Fastify server: Rex client, terminal copies, access checks |
| `web` | The page: sessions, terminal, message box, characters |
| `shared` | Zod schemas and types both sides import |
| `scripts` | The sign-in link, the systemd service and the checks |
| `design/logo` | The logo's source grid and renders |
| `corpus` | Project wiki and the briefs that built it |

## Docs

- [docs/](docs/README.md): setup, architecture and the images used here
- Project wiki: [corpus/](corpus/index.md), with the decisions, glossary, status and roadmap

## License

MIT: [LICENSE](LICENSE). Oriel began as a fork of [lexlapax/rweb](https://github.com/lexlapax/rweb) 0.5.0, a Zig bridge for reaching Rex from a phone. The code is now TypeScript, and the tag `upstream-reference` keeps the original.
