---
title: Hold the stable service's port with systemd socket activation
created: 2026-12-07
status: promoted
---

Promoted on 2026-12-11 to [brief 11](../briefs/done/11-socket-activation.md).

While the stable service is down (a restart, `service:update`, a crash) its port is free, and a process that
binds it is served the signed-in browser's requests: its page runs on Oriel's origin, gets the cookie and reads
the key from `localStorage`, and both keep working until the secret is rotated (access.md, the known limits).

Run the stable service under systemd socket activation instead: an `oriel.socket` unit holding `127.0.0.1:7690`
and `[::1]:7690` (`ListenStream=` for each, `BindIPv6Only=ipv6-only` on the `::1` one), and `oriel.service`
started by it, taking the two sockets from `LISTEN_FDS` (Node's `server.listen({ fd })`) instead of binding them.
systemd keeps the sockets open across restarts and crashes, so the port is never free while the service is
installed. `scripts/service.mjs` writes and enables the socket unit beside the service; `server.ts` uses the
inherited sockets when `LISTEN_PID` names it and binds as today otherwise (dev, the test container); the
after-listen check of the bound addresses still runs. From the 2026-12-06 security review (round 2, finding A).
