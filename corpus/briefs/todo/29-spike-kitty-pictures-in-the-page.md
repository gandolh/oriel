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
