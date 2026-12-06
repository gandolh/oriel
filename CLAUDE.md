# Oriel

Rex as a web app: a Node server in WSL (a systemd user service for the stable version, Docker for test
builds) that talks to the Rex server over its unix socket, and a React page you open in the Windows
browser on the same machine. A fork of lexlapax/rweb, being rewritten in TypeScript. Read
[corpus/index.md](corpus/index.md) first.

## Where things are

- `src/`, `build.zig`, `tools/`, `docs/`: upstream's Zig bridge and its notes, kept only as reference
  until the rewrite replaces them. Never build or extend them.
- `design/logo/`: the logo's source grid and renders (sprite-gen pixel-draw).
- `corpus/`: the wiki and the briefs.

## Hard rules

- **No secrets.** Never write a key, token or password into the corpus or the repo.
- **Public repo.** No machine paths, no account names, no domains in anything committed.
- **No CI.** Don't add GitHub Actions, runners or other GitHub-specific automation.
- **Builders commit locally.** Pushing is the controller's job, after a secret scan.
- **Rex is the owner's working multiplexer.** Tests and spikes use only sessions they create, labelled
  `oriel-test-`, and close them when done. Never type into, resize, rename or close any other session.
- **Local only.** Oriel listens on `127.0.0.1` only (the stable service on 7690, a test container on
  7691), checks Host and Origin, and never opens a Rex listener of its own. Never restart Rex.
- **English** in everything written into the repo.

## brief-board

Brief progress goes on brief-board. Run `brief-board guide` before you
start or resume a brief, and follow it.
