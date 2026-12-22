---
title: Kitty pictures in the page, with xterm.js and a picture layer
created: 2026-12-21
status: promoted
---

From [brief 29's spike](../briefs/done/29-spike-kitty-pictures-in-the-page.md)
([spike-kitty-pictures.md](../wiki/spike-kitty-pictures.md)): its verdict, outlined as a build. It waits for the
owner's go and the two calls at the end.

## The page: `web/src/features/terminal/`

- A `pictures.ts` beside `Terminal.tsx`, after the spike's `corpus/verify/29-kitty-pictures/xterm-layer.mjs`:
  - a splitter in front of every `term.write` (stream bytes and snapshots alike) that takes APC `G` out, across
    chunk boundaries;
  - an image store keyed by id and capped in bytes (32 MiB, wterm's default), cleared on a snapshot;
  - the actions `t`, `T`, `p` and `d`, with direct bytes only (`t=d`) in `f=24`, `f=32` and `f=100`;
  - each placement drawn as an xterm.js decoration at the cursor, with `pointer-events: none`;
  - the cursor moved past it as Ghostty moves it, unless `C=1`.
- Unicode placeholders (`U=1`): the layer reads the placeholder cells (the image id from the foreground colour, row
  and column from the diacritics) and draws the matching slice of the picture over them. In scope unless the owner
  drops them; Rex supports them, and today they show as boxes.
- Nothing else in the terminal changes: keys, selection, copy, the mouse, WebGL, the bounded counts and the widths
  stay.
- Tests with the server's Kitty-on wasm as the oracle: the same bytes through it and through the layer give the same
  cursor and rows. Cases: `a=T`, `a=p`, `C=1`, offsets, a picture at the bottom of the screen that scrolls, the
  alternate screen, `a=d`, chunks split anywhere.

## The server

- The mirror's wasm built from source with Kitty graphics on (`corpus/verify/29-kitty-pictures/build-wasm.sh`: Zig
  0.17.0, Ghostty `5d1dc62`, three patches). It is vendored like today's, with a manifest of commit, Zig version,
  patches, size and sha256, and checked when the server starts. This revisits [decisions.md](../wiki/decisions.md)'s
  prebuilt, signed file.
- The re-seed after an APC `G` goes: the copy follows the stream with Rex's rows.
- `snapshot()` adds, after the formatter's VT, each stored image as APC `G` (`a=t`, `f=32`, base64 in 4,096-byte
  chunks) and each placement on screen (the cursor to its cell, `a=p`, `C=1`), then puts the cursor back. A viewer
  that joins, reloads or falls behind gets the pictures.
- Bounds: the APC buffer's Kitty share raised from none to at least a chunk; an image storage limit per block (a
  5 MiB picture took the instance to 50.9 MB, and linear memory never shrinks).
- `npm run test:rex`, and brief 25's tests, with the new wasm; brief 18's scripts run against it.

## The owner's calls

- **Path pictures** (`t=f`, `t=t`): left out, or read by Oriel's server with the refusals the spike page lists.
- **The server's wasm**: self-built with Kitty graphics on, so later viewers get pictures. The other option keeps the
  prebuilt file and only stops the re-seed's snapshot from reaching viewers that followed the stream (the hub would
  have to keep their place across the re-seed): later viewers then get Rex's rows and no picture.
