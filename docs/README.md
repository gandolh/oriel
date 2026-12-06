# Upstream reference

These documents come from upstream rweb (lexlapax/rweb, 0.5.0). They describe the Zig bridge in `src/` and the Rex
protocol as upstream found it. They are kept as reference for the rewrite and go when it replaces them.

| Document | What it holds |
| --- | --- |
| [architecture.md](architecture.md) | Components, the request checks, how output reaches the browser and input gets back |
| [rex-web-research.md](rex-web-research.md) | Rex's control and data protocols, from its own `llms.txt` |
| [phase0-result.md](phase0-result.md) | The live test that proved the snapshot-decoding mirror |
| [phase1-result.md](phase1-result.md) to [phase5-result.md](phase5-result.md) | What each upstream phase built and measured |
| [PLAN.md](PLAN.md) | Upstream's plan, with the reasons behind its choices |
| [design-research.md](design-research.md) | Research done before the first line of code |
| [windows.md](windows.md) | Running next to Rex Server for Windows: the named pipe and its checks |
| [security-hardening-2026-11-23.md](security-hardening-2026-11-23.md) | The security model upstream built to |
| [file-transfer.md](file-transfer.md) | Upload and download design |
| [split-layout.md](split-layout.md) | The phone, tablet and desktop views and split panes |
| [vendored-browser-code.md](vendored-browser-code.md) | How the browser terminals in `src/bridge/web/vendor/` are rebuilt |
| [user-guide.md](user-guide.md) | Upstream's user guide, with its Tailscale and SSH setups |
