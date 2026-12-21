---
summary: Brief 29's spike (2026-12-21) - four ways to draw Kitty pictures in the page, on brief 19's picture program in an oriel-test- session on the test container. libghostty-vt built from source with Kitty graphics on (Zig 0.17.0, Ghostty 5d1dc62, three one-line patches, wasm sha256 556ba618...) decodes the picture and keeps Rex's rows. wterm with @wterm/ghostty, a canvas of our own over that wasm, and xterm.js with a picture layer of our own all drew the picture at 80x24 and 250x60 with the rows where Rex has them; ghostty-web drew none. Every picture vanished 300 ms later, when the server's re-seed sent a picture-less snapshot. A 5 MiB picture crossed the viewer socket in 90 frames; the 64 KiB cap is inbound only. Verdict - build xterm.js with a picture layer (about 1.5 KB gzipped, nothing else in the page changes), with the server's mirror on the Kitty-on wasm so the re-seed can go and later viewers get the pictures; path pictures are the owner's call.
updated: 2026-12-21
---

# Spike: Kitty pictures in the page

Rex tells programs it shows Kitty pictures, and xterm.js drops them ([terminal-features.md](terminal-features.md)).
This spike ran brief 19's picture program (a 64x64 PNG shown with `a=T`, placed again with `a=p`, and as a virtual
placement with Unicode placeholders, `U=1`) on today's page and on four candidates. Each candidate was fed by the
block's real viewer socket on the test container (built from `4b3a8c8`). Scripts and how to re-run every step:
`corpus/verify/29-kitty-pictures/` (its README).

Versions: Rex 1.0.1 (`fd6318a2`); Node 26.15.0; Chromium from Playwright 1.63.0, run without WebGL; xterm.js 6.0.0;
`@wterm/dom`, `@wterm/core` and `@wterm/ghostty` 0.6.1 (Apache-2.0, a core built from Ghostty v1.3.1 with wterm's
patches); `ghostty-web` 0.4.0 and 0.4.0-next.33.g3b8e484 (MIT). One run of each, on 2026-12-21.

## Verdict

**Build candidate 4: xterm.js kept for text, the pictures drawn in a layer of our own.** It drew `a=T` and `a=p` at
both sizes with the rows where Rex has them. It keeps everything the page has: the keys, the composition, selection
and copy, the mouse and wheel, WebGL, the bounded counts and Unicode 11 widths. It also keeps the 2026-12-06 decision
to draw with xterm.js ([decisions.md](decisions.md)). The layer is about 1.5 KB gzipped, and it drew at the cost
of bare xterm.js on its DOM renderer, the lowest of the four (today's page, on WebGL, wasn't measured). Against it: Oriel owns the Kitty parsing and Ghostty's rule for moving the cursor past a
picture. Only `a=T` and `a=p` at the cursor were tried: `C=1`, offsets, a scroll region, deletes (`a=d`) and the
alternate screen were not. A mismatch puts the rows off until the next snapshot. Unicode placeholders still show as
boxes until the layer reads the placeholder cells.

The others, in order:

- **wterm** comes second. Ghostty does the Kitty work, so the rows are right by construction, and its widths are
  Ghostty's own, as Rex's are (not measured here). But the terminal costs twice the JS (253 KB gzipped against 127 KB). Everything in
  `web/src/features/terminal/` would be rewritten against its API. It doesn't draw `U=1` either. The decision log
  rejected it on 2026-12-06 as a Vercel Labs experiment, and it is still 0.6.1.
- **Our own renderer** is the only one that drew `U=1` and can decode a Ghostty snapshot. But it is 531 KB gzipped,
  and the cursor, styles, selection, copy, the mouse, history and input method would all be built from nothing.
- **ghostty-web** drew no picture in either build.

**The server change every candidate needs.** Since brief 25 the mirror re-seeds 300 ms after an APC `G`, and every
viewer gets a snapshot without the picture. Measured: 1.5 s after the program, every candidate's picture was gone,
with one snapshot received. The mirror built on this spike's wasm follows the stream with Rex's rows (brief 19's
probe and `decode.ts` both found it), so the re-seed can go. A viewer that joins later then gets the pictures from
the server (below). This replaces Task 25's signed, prebuilt wasm with one built here from source with three
patches. That is a revisit of [decisions.md](decisions.md)'s "The mirror is libghostty-vt, vendored as wasm" for
the controller to take to the owner. The build is outlined in
[kitty-pictures-in-the-page.md](../todos/kitty-pictures-in-the-page.md).

**What would change the answer:** wterm reaching 1.0 and drawing `U=1`; a program the owner uses that needs `U=1`
(leaf names "direct Kitty graphics", but isn't installed here and wasn't tried); or xterm.js gaining an APC handler.

## Step 1: the baseline

Today's page, read as soon as `AFTER-U` showed: rows from `IMG-T` at `AFTER-T` 2, `IMG-P` 3, `AFTER-P` 5, `IMG-U` 6,
`AFTER-U` 11, where Rex has 5, 6, 11, 12 and 17. Each fixed picture leaves the rows after it 3 too high. No picture
is drawn: a blank row where it was, and the placeholders as boxes. 1.5 s later one snapshot had arrived (the
re-seed), and the rows matched Rex. Run again with the committed script after the fix to its reads, with the same rows.

```sh
NODE_PATH=<playwright>/node_modules node corpus/verify/29-kitty-pictures/page-check.mjs --bundles <bundles> \
  --wasm <kitty wasm> --wterm-wasm <@wterm/ghostty's wasm> --only baseline
```

## Step 2: the build

Zig 0.17.0, the `minimum_zig_version` of Ghostty's `build.zig.zon`, from ziglang.org's tarball (sha256
`1cbe9df9f27e6b78d14ccbca43b6703a404ef79ef1c463de901d7f088d4e2026`, as its download index publishes). Ghostty
`5d1dc626f6e6ca98cf6187042837c4c6ca1996f9`, the commit of the vendored wasm. `build-wasm.sh` changes three lines:

1. `kittyGraphics()` no longer turns Kitty graphics off on every freestanding target. It was the only reason both
   prebuilt files have them off.
2. On a freestanding target every medium but direct bytes is refused before a path is read. Reading a file doesn't
   compile for wasm (no `PATH_MAX`).
3. Wuffs, already linked when Kitty graphics are on, becomes the library's default PNG decoder. A library build has
   none, and a browser has no synchronous one to hand its callback.

`zig build -Demit-lib-vt -Dtarget=wasm32-freestanding -Doptimize=ReleaseFast -Dstrip=true` gives
`ghostty-vt.wasm`: 1,775,129 bytes (528,261 gzipped), sha256
`556ba618c0ea34a95ea892e11dfafc6bc4d302fe24d395ce663e8d1355c7169b`, no imports, version
`1.1.1-dev+5d1dc62.kitty`. The vendored file, Kitty off, is 1,275,288 bytes (382,736 gzipped). `decode.ts`, 10 of
10: the image iterator lists the two fixed placements (8x4 cells, 64x64 pixels) and the four placeholder rows; one
image is stored, 64x64, with brief 19's exact pixels; the rows land where Rex has them; and a snapshot of the
terminal keeps the image and its placements (18,405 bytes, decoded in 4.4 ms). brief 19's
`probe.ts image` with this wasm decoded Rex's own snapshot with the picture in it (one image, 16,384 bytes of
pixels), and following the stream left the rows where Rex has them.

```sh
LIB_VERSION=1.1.1-dev+5d1dc62.kitty bash corpus/verify/29-kitty-pictures/build-wasm.sh <ghostty>/src <zig> <cache> <out>
npx tsx corpus/verify/29-kitty-pictures/decode.ts <out>/bin/ghostty-vt.wasm
npx tsx corpus/verify/19-terminal-features/probe.ts image <out>/bin/ghostty-vt.wasm
```

## Step 3: the candidates

Each candidate ran in a page of its own, served under the container's origin, at 80x24 and then 250x60. The page was
read as soon as the run's own `AFTER-U` showed, in one call. Every read came before any snapshot. Sizes are what the
page loaded (each includes the spike's 1.1 KB gzipped harness). Today's terminal chunk is 488,713 bytes, 126,947
gzipped (287,946 for the whole page). Draw cost is Chromium's main-thread task time for a full screen of 16-colour
text written to a fresh terminal, then the picture over it, each followed by three frames.

```sh
node corpus/verify/29-kitty-pictures/bundle.mjs --out <bundles> --wterm <wterm>/node_modules \
  --ghostty-web <gw>/node_modules --ghostty-web-next <gw-next>/node_modules
NODE_PATH=<playwright>/node_modules node corpus/verify/29-kitty-pictures/page-check.mjs ... \
  --only wterm,ghostty-web,ghostty-web-next,own,xterm-layer
```

| | 1. wterm 0.6.1 | 2. ghostty-web 0.4.0 / next.33 | 3. our own renderer | 4. xterm.js + layer |
| --- | --- | --- | --- | --- |
| Loaded, raw | 787,903 (JS 179,644, CSS 8,632, wasm 599,627) | 638,166 / 1,350,632 (wasm inlined) | 1,782,609 (JS 7,480, wasm 1,775,129) | 355,265 (JS 349,960, CSS 5,305) |
| Loaded, gzipped | 252,661 (52,760 + 2,241 + 197,660) | 184,838 / 461,081 | 531,246 (2,985 + 528,261) | 92,012 (90,067 + 1,945); the layer about 1.5 KB |
| Picture, 80x24 and 250x60 | `a=T`, `a=p`; not `U=1` | none | `a=T`, `a=p` and `U=1` | `a=T`, `a=p`; not `U=1` |
| Rows before the re-seed | Rex's, both sizes | 0.4.0: 3 high at 80x24, then stopped answering at 250x60; next: 3 high at both | Rex's, both sizes | Rex's, both sizes |
| After the re-seed | rows right, picture gone | 0.4.0: stale rows kept; next: rows right | rows right, picture gone | rows right, picture gone |
| Text screen, ms (80x24 / 250x60) | 15 / 50 | next: 14 / 52 | 15 / 57 | 10 / 37 |
| Picture, ms (80x24 / 250x60) | 10 / 11 | next: 9 / 9 | 16 / 112 | 12 / 41 |

The screenshots taken at the early read showed each `a=T` and `a=p` picture 8 cells by 4 rows, with the marker rows
around it; our own renderer also drew the placeholder picture. They stayed in a scratch folder (they show the real
prompt) and were deleted.

- **wterm**'s DOM renderer draws pictures as canvases over the grid, from its core's graphics API (32 MiB of images a
  screen by default). Its README lists virtual placements, animation and path media as unsupported.
- **ghostty-web** 0.4.0 (an earlier run; its drifted rows show it read the new output) went to full CPU and stopped
  answering after the block grew to 250x60, twice, and after a snapshot its buffer kept rows from before. next.33's
  wasm has the image iterator, but its JavaScript draws no pictures and its snapshot restore sets image storage to 0.
- **Our own renderer** is a 2D canvas over the render state's rows and image iterator, painting every cell with
  `fillText`: untuned, which is why the picture at 250x60 (a repaint of the whole grid) took 112 ms.
- **xterm.js + layer** takes APC `G` out of the bytes before xterm.js sees them, keeps images sent as bytes, draws
  `a=T` and `a=p` as xterm.js decorations at the cursor, and writes the cursor move Ghostty makes (down `r - 1` rows,
  right `c` columns). It was measured with xterm.js's DOM renderer; the page uses WebGL, where decorations are DOM
  elements over the canvas too (not tried).

The draw costs are one run; an earlier run measured the same way gave numbers up to 2.4 times apart (wterm's text at
250x60: 21 ms and 50 ms), so read them as rough.

**Keyboard, selection, copy and the mouse**, against brief 08's and brief 15's lists in [terminal.md](terminal.md).
No adapter wired input, so these come from each package's API, not from a browser:

- **xterm.js + layer** loses nothing: it is today's terminal. The decorations sit over the cells, so they need
  `pointer-events: none`, or a press on a picture won't reach the selection or the mouse code.
- **wterm.** The keys stay, since the page's frame catches them before any terminal. wterm has its own input element
  for compositions (to check), its own selection (native DOM selection, word, line and rectangle,
  `getSelectionText`) for copy, mouse modes 1000, 1002 and 1003 and their encodings from its core for `mouse.ts`, and
  its own history scrolling. The xterm.js-only pieces go: the bounded-counts hook (Ghostty bounds counts itself), the
  Unicode 11 addon and the WebGL addon (wterm has a WebGL renderer of its own).
- **ghostty-web** has an xterm.js-like API (`onData`, `getSelection`, `modes`), no decorations; **our own** has none.

## Step 4: limits

```sh
npx tsx corpus/verify/29-kitty-pictures/decode.ts <kitty wasm>          # the server's side: written, encoded, decoded
NODE_PATH=<playwright>/node_modules node corpus/verify/29-kitty-pictures/page-check.mjs ... --only limits
```

`VIEWER_MAX_MESSAGE_BYTES` (64 KiB) is the viewer socket's `maxPayload`: it bounds what the page sends, not what it
gets. A picture travels as the program's bytes in binary frames. `big.mjs` sent raw RGBA in 4,096-byte chunks to an
80x24 block with wterm as the only viewer:

| Base64 | Sequences, bytes | Rex's `OK` | Frames to the page | Largest frame | Drawn before the re-seed |
| --- | --- | --- | --- | --- | --- |
| 1 MiB (512x384) | 256, 1,050,915 | 17 ms | 25 | 65,538 | yes, no snapshot first |
| 5 MiB (1024x960) | 1,280, 5,254,436 | 50 ms | 90 | 65,538 | yes, no snapshot first |

The socket stayed open, and both pictures went at the re-seed. Every drawing candidate gets the bytes the same way.
On the server, a big picture meets two limits. A viewer whose unsent queue passes 4 MiB (plus its last snapshot's
size) is marked behind and gets a snapshot, which today has no picture; a local browser kept up here. And the
mirror's APC buffer is 64 KiB with no share for Kitty, so today's mirror drops pictures; a mirror that keeps them
needs a Kitty share of at least one chunk (programs send 4 KiB), and a picture sent unchunked past it is lost.

A mirror with Kitty graphics on keeps the pixels raw (`decode.ts`): the 1 MiB picture was written in 4.3 ms, made a
787,741-byte snapshot (encoded in 2.8 ms, decoded in 1.3), and the instance's memory reached 13.1 MB. The 5 MiB one
was written in 22 ms, made a 3,933,469-byte snapshot (10.9 ms, 4.2 ms), and the memory reached 50.9 MB. Linear memory
never shrinks, so a block keeps that until its instance is dropped; a per-block storage limit has to be set.

## A viewer that joins later

Rex's snapshot keeps a picture's pixels; its vt redraw doesn't. Each candidate's way:

- **wterm and xterm.js + layer** can't decode a Ghostty snapshot (wterm's wasm exports no snapshot call). The server
  has to write the pictures into what it sends: the mirror on the Kitty-on wasm, and `snapshot()` adding, after the
  formatter's VT, each stored image as APC `G` (`a=t`, raw pixels in base64) and each placement on screen (the cursor
  to its cell, `a=p`, `C=1`). The cost: the self-built wasm on the server, a writer of our own, and snapshots a third
  larger than the pixels (5.2 MB for the 5 MiB picture), sent within the snapshot allowance the hub already gives.
- **Our own renderer** could decode a Ghostty snapshot in the page: Rex's, passed through, or the Kitty-on mirror's
  own encoding, which keeps image and placements. The cost: a binary snapshot message in the viewer protocol and the
  528 KB wasm in the page as well as on the server.
- **ghostty-web** draws none.

Without one of these, a viewer that joins, reloads or falls behind gets Rex's rows and no picture.

## Pictures sent as a path

Left out by the brief, and the owner's call in the build. Rex answers `OK` to `t=f` (a PNG file) and `t=t` (a
temporary file), and the stream then carries only the path. To show one, Oriel's server would read the file, in WSL,
as the owner's user, since the wasm can't (patch 2 refuses paths) and the browser has no files. It would then hand
the bytes in as if sent with `t=d`. It would have to refuse anything but a regular file (links resolved first),
devices, pipes, `/proc` and `/sys`, a file over a size cap, anything but a PNG for `t=f` (Rex refuses raw pixels from
a file), and for `t=t` a path outside a temporary folder or without `tty-graphics-protocol` in it (kitty's rule before
it deletes one). A `t=t` file is the terminal's to delete once read, so Rex may have removed it before Oriel looks
(not checked); Oriel would never delete it. The risk: a program in a session makes Oriel's server read a file it
names and show it in the browser. The program runs as the same user and could read the file itself, but the read
moves into Oriel.
