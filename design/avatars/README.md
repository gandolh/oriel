# Avatar art

Three pixel characters and the marks shown over their heads, drawn the way the logo was: sprite-gen's pixel-draw
makes the grid, and the grid is the source. The PNG renders are byte-reproducible from it.

- `walker/`, `hopper/`, `flyer/`: a 24 px canvas, nine frames each: `idle`, `idle2` (eyes closed, also used for
  sleep), `move1`-`move4` (a walk cycle, a squash-and-stretch hop, a wing flap), `held1`, `held2` (dangling from the
  pointer) and `land` (a squash). The grids are split by set (`idle`, `move`, `held`, `land`) so each set's frames
  share one floor row, as pixel-draw's checks need.
- `marks/`: a 12 px canvas, eleven frames: `think1`-`think3`, `check`, `alert`, `ask`, `key`, `error`, `sleep1`,
  `sleep2`, `heart`. They are shared and not tinted.
- `palette.json`: the logo's eight colours and a three-colour terracotta ramp (shade, base, highlight). The body of
  each character uses the ramp (`s`, `b`, `h` in the grids), which the page swaps for one of four tints.
- `pack.mjs`: reads every grid and writes `web/src/features/avatars/sprites.generated.ts`: the palette, the body
  ramp's indexes, the four tint ramps (terracotta, amber, blue, green are set at the top of `pack.mjs`) and every
  frame as rows of palette indexes. It formats the file with Prettier. Run it from the repo root:
  `node design/avatars/pack.mjs`. Running it twice changes nothing.

## Redraw a frame

Edit the frame in its `.grid.txt` (a `PALETTE` block, then one `FRAME <name>` block of rows) and render the set
without calling the model:

```
sprite-gen pixel-draw --grid design/avatars/walker/move.grid.txt --kind sprite --palette design/avatars/palette.json --out-dir <scratch>
```

Marks use `--kind icon --motion separate-icons`, and the hop uses `--motion one-hop`; both are sets whose frames
are not one pose. Copy each `frame-<name>.png` from the out folder over `<set>/<name>.png`, then repack.

To draw a new frame with the model, `sprite-gen pixel-draw --subject ... --size 24 --palette design/avatars/palette.json`
takes four named `--frames` a call. Frames drawn in separate calls can drift in shape, so fix them by hand in
the grid and render again with `--grid`. A frame that dangles (held) cannot share a floor row with standing
frames: keep it in its own set.
