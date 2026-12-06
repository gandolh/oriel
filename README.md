# Oriel

Rex as a web app. [Rex](https://www.superlogical.com/rex) is a terminal multiplexer: its server keeps your
terminal sessions running, and apps attach to them. On Linux there is only the server and the `rex` CLI. Oriel
is a window onto it: a small server next to Rex, and a page you open in your browser on the same machine. Not
affiliated with Superlogical.

<img src="design/logo/mark-32-x8.png" alt="Oriel's logo: a pixel-art oriel window with an amber terminal prompt in its middle pane" width="128">

## Status

Being rewritten. Oriel is a fork of [lexlapax/rweb](https://github.com/lexlapax/rweb) 0.5.0, a Zig bridge for
reaching Rex from a phone over Tailscale. Its ideas stay; the code becomes TypeScript on Node, and the scope
becomes one machine: Oriel runs in WSL as a systemd user service (test builds in Docker), listens on loopback
only, and talks to the Rex server over its unix socket. The plan and its decisions are in [corpus/](corpus/index.md).

The code in `src/` is still upstream's Zig bridge, kept as reference until the rewrite replaces it. It is not
built or run here.

## Licence

MIT, as upstream: [LICENSE](LICENSE). Software Oriel contains or serves keeps its own licence:
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
