> Dropped on 2026-12-22, never built: Rex reads the file itself and sends the picture on like any other, so Oriel can't
> tell which ones came from a file. The owner agreed that they show without a question
> ([decisions.md](../../wiki/decisions.md)).

# Task 32: Ask before showing a picture from a file

**Depends on:** 31.

**Builder:** Opus: a program names a file and the page may show it, only after a click.

**Before you start:** run `brief-board guide`.

Filed 2026-12-22, after the owner answered its open questions the same day. Calls marked (planner) are Claude's. Line
numbers are from that day.

## Context

A program can also send only the path of a picture and leave the reading to the terminal. Oriel asks first: the page
shows the file's name with two buttons, Show and Show all in this terminal.

Rex reads such a file itself and says OK to the program, so the stream carries the path and no picture. [The
spike](../../wiki/spike-kitty-pictures.md) left these out, under "Pictures sent as a path".

## Decisions

All settled. None is open.

- **Path pictures are shown, after asking** (owner, 2026-12-22: "yes but ask the user if they want to see it").
- **A box in the picture's place, with the file's name and the two buttons** (planner). Show all lasts as long as that
  terminal.
- **Nothing of the picture reaches the page before the click** (planner).
- **The pixels come from Rex's own snapshot if it has them** (planner). Rex has already read the file, so Oriel opens
  nothing, and a temporary file that is gone still shows. Step 1 finds out.
- **If Rex's snapshot doesn't have them, the server reads the file after the click** (planner), with every refusal the
  spike lists: only a regular file after links are resolved, no device, pipe, `/proc` or `/sys`, a size limit, PNG
  only for a plain path, and for a temporary file the folder and name rule. It never deletes a file.
- **The page names a picture by a number the server gave it, never by a path.** Otherwise a page could ask for any
  file.

## Files you OWN

- `shared/src/viewer.ts`, `server/src/domain/mirror/`, `server/src/features/viewers/`, `web/src/features/terminal/`,
  and their tests
- `corpus/wiki/decisions.md`, `corpus/wiki/terminal.md`, `corpus/wiki/access.md`

## Files you must NOT touch

- `server/vendor/`, the access plugin
- Any file outside a scratch folder made by the test

## What to do

1. In an `oriel-test-` session, send one picture by path and one by temporary file, then decode Rex's snapshot. Write
   down whether the pixels are there, and under which id.
2. Keep a list of the pictures a program named by path, with a number, the file's name and the place. Leave them out
   of what viewers get, and send the list instead.
3. Add the message for the click, for one picture or for all in that terminal. The server keeps the answer, so a
   reload doesn't ask again.
4. Draw the box. Show a long name shortened in the middle, with the whole name on hover, and the name as text, never
   as markup. Both buttons work from the keyboard, and the terminal gets the focus back.

## Acceptance

- Before the click, no message to the page holds a pixel, and with the fallback the server has opened no file. A test
  proves each.
- After Show, that picture appears for every viewer. After Show all, the next ones appear with no question, and a new
  terminal asks again.
- Tests refuse: a number the server never gave, a number from another terminal, and with the fallback each case of the
  spike's list.
- A file name with control characters or markup shows as plain text.
- Captures of the box in light and dark, at desktop and phone width, from a made-up session. They stay out of the
  repo.
- `npm run check` exits 0.
