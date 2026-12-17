# Brief 22's browser check

`browser-check.mjs` runs Oriel's page in Chromium against the real Rex and checks the message box under the terminal:
`echo hello` sent from the box runs in the shell; two lines written with Shift+Enter and sent to `cat -n` arrive as
two lines; Escape gives focus back to the terminal, and typing there still works; the box grows from one line to six with
Shift+Enter, then scrolls; with `less` started from the box,
the box is disabled, says why and hands the focus to the terminal, still after a reload; `q` quits `less` and the box
comes back; hiding the box with its switch gives the terminal its rows back (`stty size`). Each step prints `pass` or
`FAIL`; it stops at the first failure. Results: [corpus/wiki/message-box.md](../../wiki/message-box.md).

It needs Rex running (`rex` on the `PATH`), Playwright with its Chromium, and a temporary secret file, never
your own. It makes one session labelled `oriel-test-<random>` and kills it at the end; it touches no other
session, and checks that Rex's session list is the same afterwards.

Install Playwright in a scratch folder outside the repo, then run the script from the repo root with that
folder on `NODE_PATH`:

```sh
npm install --prefix <scratch> playwright
npx --prefix <scratch> playwright install chromium
ORIEL_SECRET_FILE="$(mktemp -d)/secret" NODE_PATH=<scratch>/node_modules node corpus/verify/22-message-box/browser-check.mjs
```

It runs `npm run build` first (skip it with `--no-build`) and starts the built server on `127.0.0.1:7692`, the
development port, so stop `npm run dev` first or pass `--port N`. `--screenshots <folder>` saves the page with the box
and with `less` open; the terminal shows your real prompt, so keep that folder outside the repo and delete it
afterwards. Remove the temporary secret's folder afterwards too.
