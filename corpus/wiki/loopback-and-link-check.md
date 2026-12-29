---
summary: How Oriel holds both loopback addresses and how `npm run link` checks who answers before it prints a link, moved out of access.md on 2026-12-30. Oriel listens on 127.0.0.1 and ::1 on one port and refuses to start if it can't bind either; the stable service takes both sockets from `oriel.socket` (since 2026-12-11) and serves nothing else. The link script sends a challenge to both addresses, and Oriel's proof names the address and the port it was asked on, so a process that relays the challenge gets no link printed.
updated: 2026-12-30
---

# Both loopback addresses, and the link's check

What Oriel asks of a request once it arrives is in [access.md](access.md).

Chromium resolves `*.localhost` to both `::1` and `127.0.0.1` and prefers `::1` (checked in WSL, headless
Chromium 1254). So Oriel listens on `127.0.0.1` and `::1` on the same port, checks the bound addresses after
listening, and refuses to start (exit 1, one line naming the port and the address) if it cannot bind either
(`server.ts` and `server/src/listen.ts`). `ORIEL_HOST` set keeps one binding, and anything but `127.0.0.1` or `::1` needs `ORIEL_CONTAINER=1` (the test container's `0.0.0.0`);
compose publishes the container on `127.0.0.1:7691` and `[::1]:7691`.

The stable service binds nothing itself (2026-12-11): `oriel.socket` holds both addresses and systemd passes the
sockets in (`LISTEN_PID`, `LISTEN_FDS`, read in `config.ts` and then unset). Oriel serves them only if each is
exactly `127.0.0.1` or `::1` on `ORIEL_PORT`; a wildcard, another port or a non-IP socket stops it with exit 1 and
one line naming the fd and the address, before anything is served on it (`listenOnInherited` in
`server/src/listen.ts`).

Before it prints, `npm run link` sends `GET /api/health` with a random `X-Oriel-Challenge` to `127.0.0.1:<port>`
and `[::1]:<port>` (Host `localhost:<port>`, which the Host check lets through for health). Oriel answers
`X-Oriel-Proof` = base64url(HMAC-SHA256(secret, "oriel-identity:" + challenge + ":" + public port + ":" +
address)) when the challenge is 16 to 128 base64url characters. The address is the one the connection arrived
on: `127.0.0.1` (an IPv4-mapped `::ffff:127.0.0.1` counts as it), `::1`, or `*` for any other (the test
container sees its own address). The port is `ORIEL_PUBLIC_PORT`, not the socket's, since the dev server sits
behind Vite's proxy. The link is printed only if every address that accepts a connection proves it for the
address and port the script dialled, and at least one does. So a process on the other address, or on another
port, that relays the challenge to Oriel gets back a proof naming Oriel's own address or port, and no link is
printed. Otherwise one line says what answered (or that Oriel isn't running). A wrong `--port` for the secret
read (`--port 5190` without `--dev`) fails the same way. `--dev` checks through Vite's port; `--test` reads the
container's secret, checks 7691 and is the only mode that accepts `*`.
