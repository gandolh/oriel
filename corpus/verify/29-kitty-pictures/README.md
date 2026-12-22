# Brief 29's scripts: Kitty pictures in the page

Four ways to draw a block with its Kitty pictures, on brief 19's picture program, against the test container.
Results and the verdict: [corpus/wiki/spike-kitty-pictures.md](../../wiki/spike-kitty-pictures.md).

Nothing here is a dependency of the repo. Each candidate's npm packages live in folders outside the repo, each new and
empty before its download, and the scripts take them as arguments. Run
everything from the repo root with the Node in `.nvmrc`, after `npm install`.

## The scripts

- Step 2's build script, `build-wasm.sh`, moved to `server/vendor/ghostty-vt/` on 2026-12-22, when brief 30 made its
  wasm the server's own. That folder's README has the downloads, the command and the three patches.
- `decode.ts <ghostty-vt.wasm>`: step 2's check, no Rex. Writes brief 19's picture program into a terminal of that
  wasm and checks the rows after it, the placements the render state's image iterator lists, the stored image's size
  and pixels, and a snapshot round trip; then step 4's sizes on the server's side (1 and 5 MiB of base64 written,
  encoded into a snapshot and decoded).
- `harness.mjs`: the page each candidate runs in. It opens the block's viewer socket as Oriel's page does and hands
  each message to an adapter (`create`, `reset`, `resize`, `write`, `rows`, `screen`, `pictures`, `dispose`). It
  also measures what a block costs to draw.
- The adapters, one per candidate: `wterm.mjs` (wterm's DOM renderer with `@wterm/ghostty`), `ghostty-web.mjs`,
  `own.mjs` (a canvas over libghostty's render state and its image iterator, in the wasm `build-wasm.sh` makes) and
  `xterm-layer.mjs` (xterm.js 6, with a parser of our own that takes the APC `G` commands out of the bytes, keeps the
  images sent as bytes and draws `a=T` and `a=p` as xterm.js decorations, moving the cursor past them as Ghostty
  does). Each is only enough to show a block: no input.
- `bundle.mjs --out <folder> --wterm <node_modules> --ghostty-web <node_modules> [--ghostty-web-next <node_modules>]`:
  bundles each candidate's page with the repo's esbuild, resolving its packages from the scratch folders, and prints
  every file's size, raw and gzipped. xterm.js comes from the repo's own `node_modules`. Re-run it after editing an
  adapter.
- `page-check.mjs --bundles <folder> --wasm <the Kitty build> --wterm-wasm <@wterm/ghostty's wasm>
  [--shots <folder>] [--only <list>] [--port 7691]`: steps 1, 3 and 4 in Chromium. It signs in with
  `node scripts/link.mjs --test` (the link is never printed) and makes an `oriel-test-29-` session from the page.
  Then it runs the picture program on today's page (`baseline`) and on each candidate (`wterm`, `ghostty-web`,
  `ghostty-web-next`, `own`, `xterm-layer`). Each candidate is served under the container's origin through
  Playwright's `page.route`, so its socket carries the key the page stored at sign-in. Each candidate runs at 80x24
  and at 250x60, then its draw cost is measured. `limits` sends 1 and 5 MiB of base64 to wterm.
  `pass` lines are the mechanics, `seen` lines the observations. Every run prints a row of its own (`RUN-…`), and the
  page is read only once that row and the run's last marker are on it, before the server's re-seed. A step fails if
  a snapshot came first. The session is killed at the end, even after a failure.
- `big.mjs <1|5> <out.json>`: step 4's program, run inside the terminal: one picture of exactly 1 or 5 MiB of base64
  (raw RGBA, `f=32`) in 4,096-byte chunks, between the rows `IMG-BIG` and `AFTER-BIG`.

## Check the wasm

The server's vendored file is the one the spike built, byte for byte, so the scripts take it as it is. To build it
again, follow `server/vendor/ghostty-vt/README.md`.

```sh
npx tsx corpus/verify/29-kitty-pictures/decode.ts server/vendor/ghostty-vt/ghostty-vt.wasm
```

`decode.ts` passes 10 of 10. Brief 19's own probe also runs on it:
`npx tsx corpus/verify/19-terminal-features/probe.ts image server/vendor/ghostty-vt/ghostty-vt.wasm` (needs Rex).

## Install the candidates and run the page check

Each candidate's packages go in a folder of their own, installed without their scripts:

```sh
mkdir <wterm> && npm install --prefix <wterm> --ignore-scripts @wterm/core@0.6.1 @wterm/dom@0.6.1 @wterm/ghostty@0.6.1
mkdir <gw> && npm install --prefix <gw> --ignore-scripts ghostty-web@0.4.0
mkdir <gw-next> && npm install --prefix <gw-next> --ignore-scripts ghostty-web@0.4.0-next.33.g3b8e484
node corpus/verify/29-kitty-pictures/bundle.mjs --out <bundles> --wterm <wterm>/node_modules \
  --ghostty-web <gw>/node_modules --ghostty-web-next <gw-next>/node_modules
```

The page check needs the test container up on 7691 (`npm run test:up`), Rex running, and Playwright with Chromium
installed in a scratch folder (as brief 19's README says):

```sh
NODE_PATH=<scratch>/node_modules node corpus/verify/29-kitty-pictures/page-check.mjs --bundles <bundles> \
  --wasm server/vendor/ghostty-vt/ghostty-vt.wasm --wterm-wasm <wterm>/node_modules/@wterm/ghostty/wasm/ghostty-vt.wasm \
  --only baseline,wterm,ghostty-web-next,own,xterm-layer --shots <shots>
NODE_PATH=<scratch>/node_modules node corpus/verify/29-kitty-pictures/page-check.mjs ... --only limits
```

Chromium runs without WebGL, so today's page draws with xterm.js's DOM renderer and its rows can be read. It also runs
with its local network access checks off: a page Playwright serves has no address of its own, and Chromium would
refuse its socket to the container on loopback. Oriel's own page is not affected. `ghostty-web` (0.4.0) is left out
of the run above: its renderer stops answering when the block grows to 250x60, and the check waits 150 s for it.
Screenshots show your real prompt (user and host): keep `<shots>` outside the repo and delete it afterwards.
