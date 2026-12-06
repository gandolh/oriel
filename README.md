# rweb

A web client for [Rex](https://www.superlogical.com/rex), the terminal multiplexer: open your Rex sessions in a
browser on the same machine, read them, and type into them. Not affiliated with Superlogical.

This is a fork of [lexlapax/rweb](https://github.com/lexlapax/rweb), taken at its 0.5.0 release. Upstream's
ideas stay; the code is being rewritten in TypeScript on Node (Rust only where Node cannot do the job) and the
scope narrowed to one machine: rweb
listens on loopback only, and the browser opens it on that machine.

## Status

The code in `src/` is still upstream's Zig bridge, kept as the reference for the rewrite. It is not built or run
in this fork. `docs/` holds upstream's design and protocol notes for the same reason; see
[docs/README.md](docs/README.md).

## Licence

MIT, as upstream: [LICENSE](LICENSE). Software rweb contains or serves keeps its own licence:
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
