# Task 21: Avatar art: three pixel characters and their marks

**Depends on:** nothing.

**Builder:** Sonnet: the drawing runs through sprite-gen's `pixel-draw`, and the owner picks the characters.

**Before you start:** run `brief-board guide`.

## Context

Oriel will show a small pixel avatar for each Rex session, walking on top of the message box ([23](../todo/23-avatars-on-the-message-box.md)). This brief draws the art: three characters, each with a few animation frames, and the small marks shown over their heads for a session's status. It draws them the way Oriel's logo was drawn, with sprite-gen's `pixel-draw`, and packs them into a module the page can import.

## What is known (checked 2026-12-12)

- `design/logo/` holds the logo's source as `mark-32.grid.txt` (a `PALETTE` block, then rows of palette keys) and `mark-32.palette.json` (8 fixed colours: `#171A22`, `#4A4855`, `#7D7A88`, `#B9B6C2`, `#1D3550`, `#356F99`, `#F0B45A`, `#FFF1D6`), plus its PNG renders.
- `pixel-draw` draws 8 to 48 px pixel art (best at 32 px or less) with Claude on the owner's login. It takes named `--frames` (4 per call), `--walk-cycle`, `--palette`, `--candidates`, and `--grid` to check and render an edited grid without calling the model. The grid is the source; its PNGs are byte-reproducible. Frames drawn in separate calls can drift in shape, so fix them by hand in the grid and re-render with `--grid`.
- sprite-gen's checks: no lone opaque pixel, clear corners, and the frames of one set on one floor row, within a pixel of one height.
- sprite-gen isn't on the `PATH`, and the repo never names a machine path. The controller gives the builder its location in the dispatch prompt.
- ESLint and Prettier ignore `design/`; knip doesn't (`knip.config.js` ignores only `corpus/**`).

## Decisions

All settled. None is open.

- **Original characters.** No Anthropic mark or Claude Code mascot: the repo is public. They can nod to Claude with a warm terracotta, but the shapes are Oriel's own.
- **Three characters, told apart by how they move:** a walker with two legs, a hopper with no legs, and a flyer with wings.
- **24 px canvas,** shown at 2x (48 CSS pixels).
- **Palette:** the logo's 8 colours plus at most 3 for a terracotta ramp. Each character's body uses one 3-colour ramp, marked in the grid's palette block, which the page swaps for one of 4 tints so two sessions with the same character look different. `pack.mjs` holds the four ramps: terracotta (the drawn one), amber, blue and green. Pick each so the body reads against both the page's light and dark backgrounds.
- **Frames per character:** move ×4 (a walk cycle, a hop, a flap), idle ×2 (the second with closed eyes, which also serves for sleep), held ×2 (dangling from the pointer, legs or wings kicking) and landing ×1 (a squash). That's 9 frames, and status poses come from the marks.
- **Marks, shared and not tinted,** at 12 px: a thought bubble ×3 (one, two and three dots), a check (done), `!` (waiting for permission), `?` (a question), a key (a password), `×` (error), `z` ×2 (sleep) and a heart (greeting). That's 11 frames.
- **Packing:** `design/avatars/pack.mjs` reads every grid and writes `web/src/features/avatars/sprites.generated.ts`: each frame as rows of palette indexes, with the palette, the body ramp's indexes and the four tint ramps. It runs Prettier on what it writes. The page paints frames itself, so no image file ships and no image library is added. A test beside it checks every frame's size and palette keys, which also keeps knip from calling the module unused before brief 23 imports it. `knip.config.js` ignores `design/**`, as ESLint and Prettier already do.
- **Owner look stop** on the characters before any frame beyond idle is drawn.

## Files you OWN

- `design/avatars/` (new): the grids, the palettes, the renders, `pack.mjs` and a README saying how to redraw and repack
- `web/src/features/avatars/sprites.generated.ts` (new, written only by `pack.mjs`) and its test
- `knip.config.js` (the `design/**` ignore)
- `corpus/wiki/status.md`, `corpus/log.md`

## Files you must NOT touch

- Anything else under `web/src/`, and `server/`, `shared/`
- `package.json` and the lockfile

## Steps

1. Draw each character's idle frame with `--candidates 3`, in the palette above.
2. **Owner look stop.** Put the nine candidate renders side by side in one PNG at 4x, once on the page's light background and once on its dark one, commit it under `design/avatars/candidates/`, leave the ticket In Progress with a comment naming the file, and report BLOCKED until the owner picks one per character. Make any change the owner asks for before step 3.
3. Draw the picked characters' other frames, a walk cycle with `--walk-cycle`, then fix drift by hand and re-render with `--grid`.
4. Draw the marks, then write `pack.mjs` and run it.

## Acceptance

- `design/avatars/` holds the grid and render of each frame (9 per character, 11 marks) and passes sprite-gen's checks.
- `node design/avatars/pack.mjs` writes `sprites.generated.ts`, and running it twice changes nothing.
- `npm run check` passes.
- The candidates file is removed once the picks are in the log.

## Owner steps

- The look stop in step 2: pick one candidate per character.

## Outcome (2026-12-16)

The owner's picks at the look stop (2026-12-15): walker c2, hopper c1, flyer c3. `design/avatars/` holds a grid and a
PNG render of each frame: 9 per character (idle, idle2, move1-4, held1-2, land) and 11 marks (think1-3, check, alert,
ask, key, error, sleep1-2, heart), with `palette.json` (the logo's 8 colours and a terracotta ramp), `pack.mjs` and a
README. `node design/avatars/pack.mjs` writes `web/src/features/avatars/sprites.generated.ts` (palette, body ramp
indexes, four tint ramps, every frame as rows of palette indexes; -1 is transparent); a second run changes nothing
(same checksum). Its test, `sprites.generated.test.ts`, checks frame counts and sizes, palette indexes, clear corners,
the body ramp in every idle frame and the tints. `knip.config.js` ignores `design/**`. The candidates folder is gone.

How the frames were made: the idle grids, the walker's walk cycle and the think and check marks came from pixel-draw.
The model drew the other sets once yesterday and failed its gates (frames off the floor row; widths), so the rest were
derived by hand from the picked idle grids and rendered with `--grid` (no more model calls): eyes closed for idle2,
the move frames of the hopper as squash and stretch on the floor row, the flyer's flap by moving its wing, held as the
body hung from the top with the move frames' legs or the hopper sheared, land as a squash, and seven marks drawn by hand.
pixel-draw's checks pass on every set (G6 with `--motion` for the hop and the separate marks). The flyer's wing
moves a few pixels and reads weakly; redrawing it is a follow-up if brief 23 shows it badly.

- `npm run check` on Node 26.15.0: exit 0, 52 test files and 438 tests (Task 17 left 51 files, 432 tests; this adds one
  file and six tests).
