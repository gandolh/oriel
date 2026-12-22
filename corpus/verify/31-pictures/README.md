# Brief 31's browser check

`browser-check.mjs` runs Oriel's page in Chromium, with WebGL on, against the real Rex. A program in a session of its
own prints the 64x64 test picture, and the check finds the picture on the page's canvas, in the cells Rex gives it, at
80 by 24 and at 250 by 60, after a reload and in a second tab. Then it drags a selection across the picture and copies
the text around it, draws one with placeholders, and clears the screen. Each step prints `pass` or `FAIL`, and it
stops at the first failure. Results: [corpus/wiki/terminal.md](../../wiki/terminal.md).

It needs Rex running (`rex` on the `PATH`), Playwright with its Chromium, and a temporary secret file, never your own.
It makes one session labelled `oriel-test-<random>` and kills it at the end. The setup is the one of
[brief 15's check](../15-mouse/README.md):

```sh
ORIEL_SECRET_FILE="$(mktemp -d)/secret" NODE_PATH=<scratch>/node_modules npx tsx corpus/verify/31-pictures/browser-check.mjs
```

It runs `npm run build` first (skip it with `--no-build`) and starts the built server on `127.0.0.1:7694`, or the port
in `--port N`. `--shots <folder>` saves pictures of the terminal alone; give a folder outside the repo.
