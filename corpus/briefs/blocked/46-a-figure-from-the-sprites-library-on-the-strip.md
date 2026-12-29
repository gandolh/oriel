# Task 46: A figure from the sprites library on the strip

**Blocked by:** the owner's yes to its drawing on the design board

**Depends on:** the `sprites` library at 1.1.0 (my-personal-skills, task 160).

**Builder:** Sonnet, once the size is settled: one more sheet and a table from a mood to a scene.

**Before you start:** run `brief-board guide`, and read [avatars.md](../../wiki/avatars.md).

Filed 2026-12-29.

## Context

The owner is having the typical gestures of each agent's trade drawn for brief-board, in a shared library called
`sprites`, and wants them used in Oriel too. Oriel's avatars are three creatures, one for each session, on a strip of
48 px (`web/src/features/avatars/`).

Two things stand in the way. A session in Oriel is a terminal, not an agent of a known type, so of the library's
people only the plain helper fits, with its scenes for thinking, working and asking. And a person of the library is
28 px tall in a 32x32 picture, while a creature is drawn on 24 px and shown twice as large. So a drawing comes first.

## To draw

The strip at 1280 in light and at 390 in dark with four sessions: two plain shells as creatures, as today, and two
that run Claude Code as the library's helper, one working and one asking. Two answers:

- **A.** The helper at its own size, 32 px, on the strip as it is.
- **B.** The helper twice as large, on a strip of 64 px. Say in the note how many rows of the terminal that costs.

If neither reads well beside the creatures, the answer is no, and this task moves to `superseded/`.

## Decisions

Settled, whichever answer wins:

- **Only a session that runs Claude Code gets the helper.** The status feed says which. A plain shell keeps its
  creature.
- **The mood picks the scene:** work plays the helper's scenes and `think`, blocked plays `ask`, done plays `cheer`
  once. The marks over the head stay as they are.
- **What the people can't do, they don't.** The library has no picture for dangling from the pointer or for landing,
  so a helper that is dragged stands, and it is put down without a fall.
- **The copy is vendored** into `web/vendor/sprites/` and painted in the page, as the creatures' sheets are.
- **The controller's pick is to wait for the drawing** with no favourite: this may well be a no.

Open until the drawing has its yes: the size, and with it the files, the steps and the acceptance.

## Files you OWN

To be listed after the yes. Either way: `web/src/features/avatars/` and its tests, `web/vendor/sprites/` (written by
the vendor script only), `corpus/wiki/avatars.md`, `corpus/wiki/status.md`, `corpus/log.md`.

## Files you must NOT touch

- `server/`, `shared/`, the terminal, the message box.

## Acceptance

To be written after the yes. It will hold at least:

- [ ] The builder's screenshots stand beside the drawing.
- [ ] The frame budget of [avatars.md](../../wiki/avatars.md) holds with twelve avatars.
- [ ] `npm run check` passes, but for the tests that need `::1` where the machine lacks it.
