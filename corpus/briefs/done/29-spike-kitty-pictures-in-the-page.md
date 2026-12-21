# Task 29: Spike: Kitty pictures in the page

**Depends on:** [19](../done/19-spike-kitty-images-and-what-rex-tells-programs.md), which found what pictures do,
and [25](../done/25-the-mirror-is-libghostty.md), which made the server's copy libghostty and re-seeds it after a
picture. It runs after 28 in number order, so "today's page" below has Unicode 11 widths.

**Builder:** Opus: four renderers compared on the same program, a wasm built from source, and a verdict that may
change the page's terminal.

**Before you start:** run `brief-board guide`.

Filed 2026-12-20 from the todo [images-in-the-browser](../../todos/images-in-the-browser.md). The owner chose to run
the spike now, in the backlog grill of 2026-12-20 (rejected: park it until asked, drop it).

## Context

Rex answers the Kitty graphics query with OK, so programs that show pictures send them. The bytes reach Oriel
unchanged and xterm.js 6 drops them ([terminal-features.md](../../wiki/terminal-features.md)). leaf says its custom
fonts need Kitty graphics; `kitten icat` and a file manager's previews show nothing. Since Task 25 the rows after a
picture are repaired: the mirror re-seeds from Rex's redraw 300 ms after an APC `G`, and viewers get the fresh
snapshot ([streams-and-mirror.md](../../wiki/streams-and-mirror.md), "Pictures re-seed the copy"). What is left is
drawing the picture.

## What is known (checked 2026-12-20)

- Neither Zig nor `kitten` is installed on this machine, and nothing needs root to fetch Zig: its release tarballs
  unpack and run from any folder.
- Ghostty's prebuilt wasm files have Kitty graphics off (`ghostty-vt.wasm` on 2026-12-16 and 2026-12-17,
  `ghostty-vt-small.wasm` on 2026-12-17). The server's vendored build is one of them.
- Task 19's picture bytes are in `corpus/verify/19-terminal-features/` (`picture.mjs`, `image.mjs`): they send a
  4-row picture as base64 (`t=d`) without kitty installed.
- The viewer socket's messages stop at 64 KiB (`VIEWER_MAX_MESSAGE_BYTES`); a picture is up to megabytes of base64.

## Decisions

All settled. None is open.

- **Four candidates, on the same picture program** in an `oriel-test-` session:
  1. wterm with `@wterm/ghostty`;
  2. ghostty-web;
  3. a renderer of our own over libghostty's render state (`ghostty_render_state_*`, with its image iterator), in a
     wasm built from source with Kitty graphics on;
  4. xterm.js kept for text, with the pictures drawn in a layer of our own above it.
- **Pictures sent as bytes only** (`t=d`, chunked or not). Pictures sent as a path (`t=f`, `t=t`) are left out: showing
  them would mean Oriel's server reading files a program names. The page records what reading them would take (where
  the read would happen, what it would have to refuse) for the owner to decide in the build brief, if there is one.
- **Zig and the built wasm stay out of the repo.** Fetch Zig (the version Ghostty's `build.zig.zon` asks for) into a
  new, empty folder outside the repo, build libghostty-vt with Kitty graphics on there, and pass paths to the scripts
  as arguments. Record Zig's version, Ghostty's commit and the wasm's sha256.
- **The spike changes no product code and adds no dependency to the repo.** Candidates run from
  `corpus/verify/29-kitty-pictures/`, each with its packages installed in a scratch folder outside the repo, or from
  a CDN build pinned by version in the script. Nothing lands in `web/src/`, `server/src/` or the lockfile.
- **A viewer that joins later is part of the verdict.** Rex's snapshot keeps a picture's pixels; its vt redraw
  doesn't. For each candidate, say how a later viewer would get the picture: Rex's snapshot passed through to the
  page, or a server mirror built with Kitty graphics on (the same Zig build, replacing Task 25's vendored wasm), and
  what each costs.

## Steps

1. **The baseline.** Today's page on the picture program: what shows, and where the rows after it land before and
   after the 300 ms re-seed.
2. **The build.** Fetch Zig, build libghostty-vt's wasm with Kitty graphics on, and check it decodes Task 19's
   picture (its image iterator lists one image with the right size).
3. **Each candidate**, at 80x24 and 250x60: the bundle size (raw and gzipped, against today's page), what a block
   costs to draw, whether the picture shows, whether the rows after it land where Rex puts them, and what keyboard,
   selection, copy and the mouse lose against today's page (Task 08's and Task 15's lists are the yardstick).
4. **Limits.** How a picture of 1 MB and one of 5 MB of base64 would cross the viewer socket for each candidate that
   needs it, and what that does to the 64 KiB message cap.
5. **The verdict** in `spike-kitty-pictures.md`: one candidate to build, or none, with the reason. If one, outline the
   brief that would build it (what replaces what in `web/src/features/terminal/`, whether the server's wasm changes,
   how a later viewer gets pictures, the owner's call on path pictures) and file it as a todo. If none, say what
   would change the answer.
6. Close every `oriel-test-` session the spike made.

## Files you OWN

- `corpus/verify/29-kitty-pictures/`: the scripts and a README saying how to fetch Zig, build the wasm, check its
  sha256 and re-run each script. No wasm, no Zig, no captured terminal output, no screenshot.
- `corpus/wiki/spike-kitty-pictures.md` (new)
- `corpus/wiki/terminal-features.md` (facts only), `corpus/wiki/open-questions.md`, `corpus/wiki/status.md`,
  `corpus/log.md`, `corpus/index.md` (through `bash corpus/lint.sh --index`), a new todo if the verdict names a build

## Files you must NOT touch

- `server/src/`, `web/src/`, `shared/src/`, every `package.json` and the lockfile
- `corpus/wiki/decisions.md`: the verdict recommends; the controller takes it to the owner
- Any Rex session not labelled `oriel-test-`. Never restart Rex.

## Acceptance

- `spike-kitty-pictures.md` records Zig's version, Ghostty's commit, the wasm's sha256, Rex's version, each step's
  commands and a table of the four candidates' numbers, and a verdict.
- The picture shows in at least one candidate in a real browser on the test container, or the page says why none
  could draw it.
- The README in `corpus/verify/29-kitty-pictures/` lets someone re-run every step.
- `git status` shows nothing outside `corpus/`; `rex ls` shows no `oriel-test-` session the spike made.
- `bash corpus/lint.sh` is clean.

## Owner steps

None from the spike. A build brief it files waits for the owner's go.

## Outcome (2026-12-21)

Verdict: build xterm.js with a picture layer of our own, and move the server's mirror to libghostty-vt built from
source with Kitty graphics on, so the 300 ms re-seed can go and a viewer that joins later gets the pictures.
Everything is in [spike-kitty-pictures.md](../../wiki/spike-kitty-pictures.md); the build is outlined in
[kitty-pictures-in-the-page.md](../../todos/kitty-pictures-in-the-page.md), and its two owner calls are in
[open-questions.md](../../wiki/open-questions.md).

- **Step 1:** today's page put the rows after each fixed picture 3 high and drew none; the re-seed repaired the rows.
- **Step 2:** Zig 0.17.0, Ghostty `5d1dc62`, three one-line patches (`build-wasm.sh`); the wasm is 1,775,129 bytes,
  sha256 `556ba618c0ea34a95ea892e11dfafc6bc4d302fe24d395ce663e8d1355c7169b`. `decode.ts` passed 10 of 10 (two fixed
  placements and four placeholder rows listed, brief 19's exact pixels, Rex's rows, a snapshot that keeps them).
- **Step 3:** wterm 0.6.1 and xterm.js with the layer drew `a=T` and `a=p`; our own renderer drew those and `U=1`.
  All three kept Rex's rows at 80x24 and 250x60. ghostty-web 0.4.0 and next.33 drew nothing and drifted. Every
  picture vanished at the re-seed. Gzipped: wterm 252,661 bytes, ghostty-web 184,838 and 461,081, our own 531,246,
  xterm.js with the layer 92,012, against today's terminal chunk at 126,947.
- **Step 4:** 1 and 5 MiB of base64 reached wterm in 25 and 90 frames (largest 65,538 bytes), drawn, the socket open.
- **Step 5:** the verdict and the todo above. **Step 6:** every `oriel-test-29-` session was killed; `rex ls` showed
  none afterwards. Screenshots stayed in a scratch folder and were deleted.
- **Checks:** page check 23 of 23 (four candidates), 5 of 5 (baseline), 3 of 3 (limits); `bash corpus/lint.sh`
  clean. No `npm run check`: only `corpus/` changed, which ESLint, Prettier and knip ignore.
- **Deviations.**
  - The first builder stopped at the 2026-12-21 wrap-up, and a second one finished from its hand-off.
  - The page check's first runs could read the previous run's screen, before the shell's `clear` arrived. That
    looked like a race in our own renderer. Each run now prints a tag and is read from it, so the four candidates
    ran again. ghostty-web 0.4.0 did not, since its renderer hangs for 150 s at 250x60; its earlier rows had drifted,
    so they were the new output.
  - ghostty-web's `next` build (0.4.0-next.33) was added beside 0.4.0.
  - The candidate pages were served under the container's origin through Playwright, with Chromium's local network
    access checks off for them.
  - The sizes in step 4 are MiB of base64.
  - Keyboard, selection, copy and the mouse were compared from each package's API, since no adapter wired input.
