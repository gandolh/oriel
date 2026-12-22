# Task 31: The page draws the pictures a program shows

**Depends on:** 30.

**Builder:** Opus: a layer over the terminal that must agree with Ghostty to the row.

**Before you start:** run `brief-board guide`.

Filed 2026-12-22, after the owner answered its open questions the same day. Calls marked (planner) are Claude's. Line
numbers are from that day.

## Context

A program such as `kitten icat` or a file manager's preview sends pictures to the terminal, and Oriel's page leaves an
empty space. After this brief the page draws them, and they are there again after a reload.

[The spike](../../wiki/spike-kitty-pictures.md) tried four ways and chose this one: xterm.js keeps the text, and a
layer of our own, about 1.5 KB, draws the pictures. Its sketch is `corpus/verify/29-kitty-pictures/xterm-layer.mjs`,
and [the todo](../../todos/kitty-pictures-in-the-page.md) lists the parts.

## Decisions

All settled. None is open.

- **xterm.js stays, with our own layer** (the spike's verdict).
- **16 MiB of pictures for each terminal in the page too** (planner), so the page and the server drop the same ones.
  The oldest goes first.
- **Placeholders are in** (planner). Some programs mark a picture's place with special characters, which show as boxes
  today.
- **Only pictures sent in the stream itself.** Pictures named by a path are task 32. Until then they take their rows
  and show nothing.
- **A picture never blocks the mouse or the selection.**

## Files you OWN

- `web/src/features/terminal/`: a new `pictures.ts` and its tests, `Terminal.tsx`
- `server/src/domain/mirror/`: only the extra snapshot that task 30 kept for a page that draws no pictures
- `corpus/wiki/terminal.md`, `corpus/wiki/terminal-features.md`, `corpus/todos/`

## Files you must NOT touch

- The keys, the mouse, the widths and the counts in `web/src/features/terminal/`
- `server/vendor/`

## What to do

1. Take the picture commands out of every write, live bytes and snapshots alike (`Terminal.tsx:144` and `:151`), also
   when a command is split between two messages.
2. Keep pictures by their id, and empty the store when a snapshot arrives.
3. Draw each place, and move the cursor past it the way Ghostty does.
4. Draw the placeholders.
5. Take out the extra snapshot after a picture.

## Acceptance

- The server's wasm is the judge: the same bytes through it and through the layer give the same cursor and rows.
  Cases: shown at once, shown later by id, the cursor told to stay, an offset, at the bottom of the screen, on the
  other screen, deleted, and cut at every byte.
- In Chromium with WebGL on, against the test container: the test picture shows at 80 by 24 and 250 by 60, is there
  after a reload and in a second tab, and a selection can be dragged across it.
- An unknown or broken command draws nothing, throws nothing and leaves the text right.
- The terminal's chunk grows by less than 5 KB gzipped. Give both sizes.
- No screenshot of a real prompt in the repo.
- `npm run check` exits 0.
