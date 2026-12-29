# Brief 40's check: the tabs in the feed

`feed-check.mjs` starts the built server, signs in, opens the events feed as the page does and makes one session in
Rex. It then makes a second window, sets its terminal's title, chooses the first window, splits it, resizes the two
panes, chooses the other pane, closes one, renames the second window and closes it. Each change must show in the feed
within a second of the call that made it, the call included. Last, a second feed's first list must hold the same
windows. Each step prints `pass` or `FAIL` with its time and the windows as the feed has them.

It needs `rex` on the `PATH`, a built checkout (`npm run build`), a temporary secret file, and in `REX_SOCKET` the
socket of the Rex server to test on: it never picks one itself. It makes one session labelled `oriel-test-<random>`
and ends it. A Rex server of its own keeps it away from every session you work in:

```sh
scratch="$(mktemp -d)" && touch "$scratch/empty.lua"
rex server run --listen "unix://$scratch/server.sock" --state-dir "$scratch/state" --restore=false \
  --config "$scratch/empty.lua" &
REX_SOCKET="$scratch/server.sock" ORIEL_SECRET_FILE="$scratch/secret" \
  node corpus/verify/40-tabs-in-the-feed/feed-check.mjs
```

The server listens on port 7692, the development port, so stop `npm run dev` first or pass `--port N`. Stop the scratch
Rex server and remove its folder afterwards.
