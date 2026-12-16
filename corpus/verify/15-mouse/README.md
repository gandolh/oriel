# Brief 15's browser check

`browser-check.mjs` runs Oriel's page in Chromium against the real Rex and checks the mouse and the wheel: a click,
a drag and a notch of the wheel reach a program that turned on mouse reporting (`cat -v` after drag reporting in
SGR form), again after a reload; Shift and drag selects text and the program hears nothing; the wheel moves `less`
three lines a notch; the wheel scrolls the page's history at a shell prompt. Each step prints `pass` or `FAIL`;
it stops at the first failure. Results: [corpus/wiki/terminal.md](../../wiki/terminal.md).

It needs Rex running (`rex` on the `PATH`), Playwright with its Chromium, and a temporary secret file, never
your own. It makes one session labelled `oriel-test-<random>` and kills it at the end; it touches no other
session, and checks that Rex's session list is the same afterwards.

Install Playwright in a scratch folder outside the repo, then run the script from the repo root with that
folder on `NODE_PATH`:

```sh
npm install --prefix <scratch> playwright
npx --prefix <scratch> playwright install chromium
ORIEL_SECRET_FILE="$(mktemp -d)/secret" NODE_PATH=<scratch>/node_modules node corpus/verify/15-mouse/browser-check.mjs
```

It runs `npm run build` first (skip it with `--no-build`) and starts the built server on `127.0.0.1:7692`, the
development port, so stop `npm run dev` first or pass `--port N`. Remove the temporary secret's folder afterwards.
