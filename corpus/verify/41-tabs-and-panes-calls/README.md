# Brief 41's check: the calls for tabs and panes

`calls-check.mjs` starts the built server, signs in, opens the events feed as the page does and makes one session
through Oriel. A second client attaches to that session straight in Rex, as an app beside Oriel would. The script then
opens a tab, renames it, chooses it, splits its pane to the right and down, chooses a pane, closes a pane and closes the
tab, and waits for the feed to show each change. A viewer types a sum into the chosen tab's shell and into the chosen
pane's.

After each choice the second client's tab and pane must be where they were, and by the end it must have heard of no
choice at all. The session's last tab and that tab's only pane must refuse to close with `last_window`. Last, a third
client chooses a tab in Rex itself, and the second one's tab moves: that is the sharing Oriel keeps away from. Each step
prints `pass` or `FAIL`, most with the tabs as the feed has them (`*` is the active tab, `|` a split to the right, `/` a
split down).

It needs a built checkout (`npm run build`), a temporary secret file, and in `REX_SOCKET` the socket of the Rex server
to test on: it never picks one itself. It makes one session labelled `oriel-test-<random>`, ends it, and checks that
Rex's session list is as it was. A Rex server of its own keeps it away from every session you work in:

```sh
scratch="$(mktemp -d)" && touch "$scratch/empty.lua"
rex server run --listen "unix://$scratch/server.sock" --state-dir "$scratch/state" --restore=false \
  --config "$scratch/empty.lua" &
REX_SOCKET="$scratch/server.sock" ORIEL_SECRET_FILE="$scratch/secret" \
  node corpus/verify/41-tabs-and-panes-calls/calls-check.mjs
```

The server listens on port 7692, the development port, so stop `npm run dev` first or pass `--port N`. Stop the scratch
Rex server and remove its folder afterwards.
