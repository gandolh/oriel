# Brief 23's browser check

`browser-check.mjs` runs Oriel's page in Chromium against the real Rex and checks the avatars on the message box:
three sessions made from the page get three avatars whose feet stay on the box's top edge (a flyer's within the
48 px strip); the tooltip shows a session's label and its terminal's title (set with `printf '\033]2;…\007'`); a click
on an avatar opens its session, and typing then reaches that session's shell, also after a click on the open session's
own avatar; a drag holds an avatar under the pointer in its held frames, and on release it lands back on the floor,
with typing still reaching the shell; a session that prints OSC 7501 `working`, `blocked` with `kind=permission`, then
`done` while another is open shows the thought bubble, `!`, then the check, and opening it clears the check; the
Avatars switch hides the avatars and the strip and the terminal grows (`stty size`); twelve avatars take under 1 ms a
frame (the 95th percentile of the avatars' animation frame callbacks, timed in the page, over 5 seconds). Each step
prints `pass` or `FAIL`; it stops at the first failure. Results: [corpus/wiki/avatars.md](../../wiki/avatars.md).

It needs Rex running (`rex` on the `PATH`), Playwright with its Chromium, and a temporary secret file, never
your own. It makes up to twelve sessions labelled `oriel-test-<random>-<n>` and kills them at the end; it touches no
other session, and checks that Rex's session list is the same afterwards.

Install Playwright in a scratch folder outside the repo, then run the script from the repo root with that
folder on `NODE_PATH`:

```sh
npm install --prefix <scratch> playwright
npx --prefix <scratch> playwright install chromium
ORIEL_SECRET_FILE="$(mktemp -d)/secret" NODE_PATH=<scratch>/node_modules node corpus/verify/23-avatars/browser-check.mjs
```

It runs `npm run build` first (skip it with `--no-build`) and starts the built server on `127.0.0.1:7692`, the
development port, so stop `npm run dev` first or pass `--port N`. `--screenshots <folder>` saves the page with three
avatars, one held, the check and twelve avatars; the terminal shows your real prompt, so keep that folder outside the
repo and delete it afterwards. Remove the temporary secret's folder afterwards too.
