# Brief 19's probes

What Rex tells the programs in its sessions, whether a Kitty graphics picture reaches Oriel and what the page draws
in its place, and what a login shell and vi print. Results: [corpus/wiki/terminal-features.md](../../wiki/terminal-features.md).

Two kinds of script. These run **inside** a terminal, started by the others, with the Node that runs the probe:

- `query.mjs <out.json>`: puts the terminal in raw mode, reads `TERM`, `COLORTERM`, `TERM_PROGRAM`,
  `TERM_PROGRAM_VERSION` and any `KITTY_*` or `GHOSTTY_*` variable (no others), sends each query followed by DA1 and
  reads the reply up to DA1's answer, and writes JSON. The queries: Kitty graphics (`a=q`, direct, then a PNG file
  and a temporary file), XTVERSION, DA1, DA2, the Kitty keyboard query, `CSI 16 t` and `CSI 14 t`.
- `image.mjs <out.json>`: a 64x64 PNG shown with `a=T` (base64 in 4,096-byte chunks with `m=1`), placed again with
  `a=p`, and once more as a virtual placement with Unicode placeholders (`U=1`), each between marker rows (`IMG-T`,
  `AFTER-T` and so on); writes what it sent (count, bytes, sha256) and Rex's answers.
- `picture.mjs` (the picture and its sequences, from a fixed seed) and `tty.mjs` (raw mode, the DA1 fence) serve both.

These run **outside**, from the repo root, with the Node in `.nvmrc`, after `npm install`:

- `probe.ts env`: step 1, for a program Rex starts directly (`rex new --shell none`) and for one run from the login
  shell of a session made as Oriel's page makes one (`session.create` with a shell block).
- `probe.ts image <ghostty-vt.wasm>`: steps 2 and 4. Opens a data stream, runs `image.mjs`, counts the APC `G`
  sequences after the snapshot against what was sent, reads `format` text and vt for the marker rows, then opens a
  fresh stream and compares its snapshot with the one before the picture (size, a run of the picture's pixels),
  decodes both with brief 18's binding (`../18-libghostty-mirror/ghostty.ts`) and follows the stream with it.
  The wasm is brief 18's: see its README for where to fetch it and the hash this spike used.
- `probe.ts shell`: step 5. A login shell's prompt (an empty line), `ls` of a temporary folder, and `vi` opening and
  closing a file in it, tallied by kind with `sequences.ts`; payloads are never kept. Whether xterm.js handles each
  kind is read from the installed `@xterm/xterm`'s source map (`InputHandler.ts`).
- `browser-check.mjs`: step 3, Oriel's page in Chromium. Makes a session from the page, runs `query.mjs` and
  `image.mjs` in it, and compares the page's rows with `rex capture`: typed in the terminal, after a resize, sent
  from the message box, on a second page, after a reload, and in a session whose picture was shown before any page
  opened it. It also counts the viewer messages (snapshots, resizes) in each case. `pass` lines are the mechanics;
  `seen` lines are observations, and the check passes whatever the page draws.

```sh
npx tsx corpus/verify/19-terminal-features/probe.ts env
npx tsx corpus/verify/19-terminal-features/probe.ts image <folder>/ghostty-vt.wasm
npx tsx corpus/verify/19-terminal-features/probe.ts shell
```

The probes need Rex running (`rex` on the `PATH`, its socket at `$XDG_RUNTIME_DIR/rex/server.sock`, or
`REX_SOCKET`). Each session is labelled `oriel-test-19-…`, runs the owner's login shell (so `unset HISTFILE` is typed
first, keeping the probes out of its history), is killed at the end, even after a failure, and any `oriel-test-19-`
session left is printed. No other session is touched. Outputs go to a temporary folder that is removed.

For the browser check, install Playwright in a scratch folder outside the repo, then run it from the repo root with
that folder on `NODE_PATH` and a temporary secret file, never your own:

```sh
npm install --prefix <scratch> playwright
npx --prefix <scratch> playwright install chromium
ORIEL_SECRET_FILE="$(mktemp -d)/secret" NODE_PATH=<scratch>/node_modules node corpus/verify/19-terminal-features/browser-check.mjs
```

It runs `npm run build` first (skip it with `--no-build`) and starts the built server on `127.0.0.1:7695` (`--port N`
for another). `--screenshots <folder>` saves the page in each case; the terminal shows your real prompt, so keep that
folder outside the repo and delete it afterwards. Remove the temporary secret's folder afterwards too.
