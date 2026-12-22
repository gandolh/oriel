# Task 30: The server's copy of a terminal keeps its pictures

**Depends on:** none. Task 29 measured it.

**Builder:** Opus: a wasm built from source, and a snapshot format of our own on top.

**Before you start:** run `brief-board guide`.

Filed 2026-12-22, after the owner answered its open questions the same day. Calls marked (planner) are Claude's. Line
numbers are from that day.

## Context

Programs can show pictures in a terminal, and Oriel's page doesn't draw them yet. This brief does the server's half:
the copy it keeps of each terminal holds the pictures and hands them to every viewer.

Today the copy runs on Ghostty's ready-made wasm, which has pictures off. So after a picture the server redraws its
copy from Rex's text (`server/src/domain/mirror/block-mirror.ts:388` and `:534-541`), and every viewer gets a screen
with no picture, 300 ms later. [The spike](../../wiki/spike-kitty-pictures.md) built the wasm with pictures on and
found that it keeps the picture and Rex's rows.

## Decisions

All settled. None is open.

- **Pictures show, and they stay** (owner, 2026-12-22). A viewer that joins later or reloads gets them.
- **The server runs a wasm built here from Ghostty's source, with pictures on** (owner, 2026-12-22). This replaces the
  ready-made, signed file of 2026-12-17 in [decisions.md](../../wiki/decisions.md). There is no signature any more, so
  the build has to give the same file again.
- **16 MiB of pictures for each terminal** (planner). One full 2560 by 1440 picture is 14.1 MiB. The wasm's memory
  never shrinks, and a 5 MiB picture already took it to 50.9 MB.
- **A picture the copy refuses starts the stream over** (planner): one sent as a path, in a piece over the size limit,
  or over the 16 MiB. The wasm doesn't move the cursor for those, so the rows would be wrong. Rex's own snapshot holds
  the pixels of the pictures, and its text redraw doesn't, so a redraw would lose the pictures already kept.
- **The page's half is task 31.** Until it is built the page drops the pictures, as today, and its rows after a
  picture are repaired by a snapshot.

## Files you OWN

- `server/vendor/ghostty-vt/`: the wasm, the manifest, the README, and the build script moved here from
  `corpus/verify/29-kitty-pictures/build-wasm.sh`
- `server/src/domain/mirror/` and its tests, `server/src/testing/kitty-picture.ts`
- `corpus/wiki/decisions.md`, `corpus/wiki/streams-and-mirror.md`, `corpus/wiki/open-questions.md`,
  `corpus/verify/29-kitty-pictures/README.md`

## Files you must NOT touch

- `web/`, `shared/`, `server/src/features/viewers/`
- Rex. It isn't restarted, and only sessions named `oriel-test-` are used.

## What to do

1. Build the wasm twice from clean folders: Zig 0.17.0, Ghostty `5d1dc62`, the three patches. Both must have the
   sha256 the spike recorded (`556ba618…`). If they don't, find out why before you go on.
2. Vendor it. The manifest also names the Zig version and the patches, and the server checks it at start as today.
   Remove the signature file, and say in the README why.
3. Turn pictures on in `bound` (`block-mirror.ts:325-334`): the storage limit, and room for one piece of a picture
   instead of none.
4. Take out the redraw after a picture. Start the stream over for the pictures the copy refuses, at most once in a few
   seconds, so a program that keeps sending them can't keep the terminal opening.
5. Add the pictures to `snapshot()`: after the text, each kept picture, each place it is shown, then the cursor back
   where it was. The todo [kitty-pictures-in-the-page](../../todos/kitty-pictures-in-the-page.md) has the exact
   commands.
6. Until the page draws pictures, a viewer that followed the stream must still get right rows. Keep one snapshot for
   it after a picture.

## Acceptance

- A test writes a picture, takes a snapshot, loads it into a fresh terminal of the same wasm, and finds the same
  pixels, places, cursor and rows.
- The same for a picture on the other screen, one that has scrolled, and one that was deleted.
- `npm run test:rex` passes, with rows equal to `rex capture` after a picture sent directly and after one sent as a
  path.
- Memory of the server with ten terminals open, before and after, with no pictures. Give both numbers.
- `npm run check` exits 0.

## Outcome (2026-12-22)

Built as decided, in one commit. Terminals keep the pictures programs show, on the server; the page draws none until
[task 31](../todo/31-the-page-draws-pictures.md).

- **The wasm:** two builds, each from a freshly unpacked source with an empty cache, both
  `556ba618c0ea34a95ea892e11dfafc6bc4d302fe24d395ce663e8d1355c7169b`, the sha256 the spike recorded. The build script,
  the downloads and the reason there is no signature are in `server/vendor/ghostty-vt/README.md`. Wuffs, the PNG decoder
  now inside the file, has its licence beside Ghostty's.
- **A picture the copy refuses** starts the stream over once output has been quiet for 300 ms, at most twice in 60 s and
  5 s apart. A stream gets three fresh starts a minute before it waits with its terminal closed, so one is always left
  for a stream that breaks. A program that sends one every half second for two minutes got 4 restarts and
  stayed live between them (a test).
- **Rex sends no paths.** Rex 1.0.1 reads a PNG named by `t=f`, `t=t` or `t=s` and streams it on as direct data, so a
  picture sent as a path arrives like any other, with no restart. That contradicts the spike's page and task 32's
  context: Oriel can't tell such a picture apart, so task 32 can't ask before showing one as it is written
  ([open-questions.md](../../wiki/open-questions.md)). A path Rex can't show itself still arrives as a path; it
  causes a restart and leaves Rex's rows.
- **Memory**, the built server with ten `oriel-test-` terminals of 3,000 lines and no pictures, one viewer each,
  medians of three runs: 150.7 MB before, 155.7 MB after (105.2 and 108.6 with none open). With pictures, a terminal's
  own memory reached 34 MiB for one of 2560x1440 and 178 MiB at worst; the numbers are in
  [streams-and-mirror.md](../../wiki/streams-and-mirror.md).
- **Different from the brief:** step 5 put the pictures after the text. Each place is written right after the line it is
  on instead, because a cursor can't go back to a row that has scrolled into the history. The pixels go before the text.
  The 16 MiB is for each of a terminal's two screens, since that is how Ghostty counts it.
- **Tests:** `pictures.test.ts` (26) and `pictures.rex.test.ts` (4, live). The two tests of the old redraw in
  `block-mirror.test.ts` are gone with it, and one in `features/viewers/routes.test.ts` now expects a snapshot and no
  redraw from Rex; that folder was off limits in the brief, and the coordinator allowed this one test.
- **Not carried in a snapshot:** picture numbers (`I=`), an animation's other frames, the link between places set
  relative to one another, and a place on a line longer than the screen.
- **Acceptance:** `npm run test:rex` exit 0, 17 tests (13 before); `npm run check` exit 0, 74 files, 641 tests (73 and
  617 before). Not done: the test container's image build, the controller's step. Owner step:
  `npm run service:update`.
