---
summary: Brief 19's spike (2026-12-17) - what Rex 1.0.1 tells the programs in its sessions, and what Oriel does with a Kitty graphics picture. Rex sets TERM=xterm-rex and TERM_PROGRAM=rex, answers the Kitty graphics query with OK (bytes, a PNG file and a temporary file alike), and passes a picture's APC G bytes to Oriel unchanged; its snapshot keeps the picture's pixels, its vt redraw doesn't. xterm.js 6 drops the picture, and because it doesn't move the cursor past it, the page and the server's mirror draw the lines that follow 3 rows high for a 4-row picture until the block is redrawn. Brief 18's prebuilt wasm, built without Kitty graphics, drifts the same way when it follows the stream. A login shell and vim 8.2 print nothing else the page needs. Verdict - yes, Oriel loses pictures today; the drift matters more than the picture. Brief 29 (2026-12-21) drew them in three of four candidate renderers with a Kitty-on wasm built from source (spike-kitty-pictures.md). Brief 31 (2026-12-22) made the page draw them.
updated: 2026-12-22
---

# Terminal features: Kitty pictures, and what Rex tells programs

xterm.js has no Kitty graphics and no OSC 133. Rex is built on Ghostty and answers the programs in its sessions
itself, so if it says it can show pictures, programs send them, and Oriel's page has to do something with them.
This spike asked Rex in throwaway `oriel-test-19-` sessions, sent it a picture, and watched the stream, the page and
the snapshot. Scripts and how to re-run them: `corpus/verify/19-terminal-features/` (its README).

Versions: Rex 1.0.1 (commit `fd6318a2`, API revision 31) in WSL; xterm.js 6.0.0 in the page; brief 18's binding with
its `ghostty-vt.wasm` (`tip`, 1.1.1-dev+5d1dc62); Node 26.15.0.

## Verdict

**Yes: a program in Rex that shows pictures sends them, and Oriel lost them until brief 31.** Rex says yes to every Kitty
graphics query, the bytes reach Oriel's server unchanged, and xterm.js drops them. The page draws blank cells where
the picture was, or a row of replacement boxes when the program uses Unicode placeholders.

The picture is the smaller loss. Ghostty moves the cursor to the picture's last row; xterm.js never sees the picture,
so its cursor stays put. Every line after a 4-row picture lands 3 rows higher on the page than in Rex. The server's
mirror is xterm.js too, so a second page opened meanwhile gets the same wrong rows. A resize of the block repairs it
(the mirror's quiet re-sync redraws from Rex), and so does a reload when no other page watches the block (the stream
starts over). Typing and the message box don't.

How much it matters: little for the shell and vim, which print nothing the page needs that xterm.js lacks (step 5).
A lot for the programs built around pictures. leaf says its custom fonts need Kitty graphics, so in Oriel they would
not show (leaf isn't installed here; not tried). An image preview in a file manager or `kitten icat` would show
nothing and push the rows after it out of place. Pictures may also arrive as a file path rather than bytes: Rex accepts a PNG file (`t=f`) and a temporary
file (`t=t`), and then the stream carries only the path, which nothing in a browser can open.

**Where brief 18's pending decision changes the answer.** The picture is lost either way: drawing it needs a renderer
with Kitty graphics in the page ([spike-kitty-pictures.md](spike-kitty-pictures.md) compares four). The drift differs:

- Keeping the xterm mirror, a picture is repaired only by a later resize or a stream that starts over. Treating an
  APC `G` in the program's bytes as a trigger for the quiet re-sync would redraw the mirror and its viewers from Rex
  300 ms after the picture. This was not built.
- A libghostty mirror from today's prebuilt wasm, which has Kitty graphics off, drifts exactly as xterm does when it
  follows the stream (step 4), and brief 18's outline drops the quiet re-sync that repairs it today. So brief 18's
  "exact from the first byte" holds only for streams without pictures. That replacement would need a build with
  Kitty graphics (from source, with Zig: neither prebuilt wasm on `tip` has them; brief 29 built one) or a redraw of
  its own after a picture. A snapshot that holds a picture decodes with the right rows, so a fresh stream repairs it.

## Step 1: what Rex tells a program

`probe.ts env`. Rex gives a program the same four variables whether it starts the program directly
(`rex new --shell none`) or the program runs from the login shell of a session made as Oriel's page makes one.
The shell started with the same values, so its startup files changed nothing:

| Variable | Value |
| --- | --- |
| `TERM` | `xterm-rex` |
| `COLORTERM` | `truecolor` |
| `TERM_PROGRAM` | `rex` |
| `TERM_PROGRAM_VERSION` | `1.0.1` |
| `KITTY_*`, `GHOSTTY_*` | none |

Rex's package (the `rex` .deb) installs the `xterm-rex` terminfo entry, with `Sync` (mode 2026), `Ms` (OSC 52), `Smulx` and `Setulc`
(styled and coloured underlines), `Tc`, `XT` and `fullkbd` (read with `infocmp -x xterm-rex`).

Each query was followed by DA1, whose reply `ESC [ ? 62 ; 22 c` ended every answer below. The replies, word for word,
were the same in both cases and in a session the page had made and sized, except `CSI 14 t`:

| Query | Reply | Hex |
| --- | --- | --- |
| `ESC _ G i=31,s=1,v=1,a=q,t=d,f=24;AAAA ESC \` | `ESC _ G i=31;OK ESC \` | `1b 5f 47 69 3d 33 31 3b 4f 4b 1b 5c` |
| `ESC _ G i=32,a=q,t=f,f=100;<a PNG file's path, base64> ESC \` (added) | `ESC _ G i=32;OK ESC \` | `1b 5f 47 69 3d 33 32 3b 4f 4b 1b 5c` |
| `ESC _ G i=33,s=1,v=1,a=q,t=t,f=24;<a temporary file's path> ESC \` (added) | `ESC _ G i=33;OK ESC \` | `1b 5f 47 69 3d 33 33 3b 4f 4b 1b 5c` |
| XTVERSION `ESC [ > q` | `ESC P >\|rex 1.0.1 ESC \` | `1b 50 3e 7c 72 65 78 20 31 2e 30 2e 31 1b 5c` |
| DA1 `ESC [ c` | `ESC [ ? 62 ; 22 c` | `1b 5b 3f 36 32 3b 32 32 63` |
| DA2 `ESC [ > c` | `ESC [ > 1 ; 0 ; 0 c` | `1b 5b 3e 31 3b 30 3b 30 63` |
| Kitty keyboard `ESC [ ? u` | `ESC [ ? 0 u` | `1b 5b 3f 30 75` |
| Cell size `ESC [ 16 t` | `ESC [ 6 ; 16 ; 8 t` | `1b 5b 36 3b 31 36 3b 38 74` |
| Text area `ESC [ 14 t` | `ESC [ 4 ; 384 ; 640 t` (no client had sized the block: 80x24) | `1b 5b 34 3b 33 38 34 3b 36 34 30 74` |
| The same, after the page sized it | `ESC [ 4 ; 592 ; 920 t` (115x37) | |

DA1 has no attribute `4`, so Rex claims no sixel. The Kitty keyboard reply means Rex has the protocol, no flags set.
A file sent with `t=f` must be a PNG: the same query with raw pixels was refused with
`EBADF: a file transmission must be a PNG (f=100)`. Rex's cells were 8x16 pixels with no client sizing the block,
and still 8x16 after Oriel's page sized it: the page sends no cell size, so a program gets 8x16 however large the
browser draws the cells.

## Step 2: a picture through the stream

`probe.ts image`. The program in the session (`image.mjs`) sent a 64x64 RGBA PNG (14,153 bytes, 18,872 of base64)
with `a=T,f=100,c=8,r=4` in five chunks with `m=1`, placed it again by id (`a=p`), and made a virtual placement
(`a=p,U=1`) followed by 4 rows of 8 placeholder cells: 7 APC `G` sequences, 18,991 bytes. Rex answered each:
`ESC _ G i=7;OK ESC \`, `ESC _ G i=7,p=2;OK ESC \` and `ESC _ G i=7,p=3;OK ESC \`.

After the snapshot, the data stream carried the same 7 sequences, the same 18,991 bytes with the same sha256, and no
rex1 message among them. Rex passes a picture to Oriel unchanged.

`format` text for those rows: `IMG-T`, 4 empty rows, `AFTER-T`, `IMG-P`, 4 empty rows, `AFTER-P`, `IMG-U`, the 4
placeholder rows (each cell U+10EEEE and its two diacritics), `AFTER-U`. So Rex keeps the picture's 4 rows and leaves
the cursor on its last one.

`format` vt with Oriel's extras holds no APC `G` at all. The rows under a picture are bare line ends; the placeholders
are text in colour 7. The vt redraw, Oriel's seed for a new stream, has Rex's layout but not the picture.

## Step 3: what Oriel shows

`browser-check.mjs`, Chromium with the DOM renderer, the page's rows against `rex capture`. Rows are counted from
`IMG-T`; Rex had `AFTER-T` 5, `IMG-P` 6, `AFTER-P` 11, `IMG-U` 12, `AFTER-U` 17 in every case.

| Case | The page | Snapshots sent to the page | Same as Rex |
| --- | --- | --- | --- |
| Typed in the terminal while the page watches | 2, 3, 5, 6, 11 | 0 | no |
| Then the window resized (1280x800 to 1100x760) | 5, 6, 11, 12, 17 | 1 | yes |
| Sent from the message box | 2, 3, 5, 6, 11 | 0 | no |
| A second page opened while the first holds the block | 2, 3, 5, 6, 11 | from the mirror | no |
| Typed again, then the page reloaded, no other viewer | 5, 6, 11, 12, 17 | 1 | yes |
| A session whose picture was shown before any page opened it | 5, 6, 11, 12, 17 | from a fresh seed | yes |

Where `a=T` and `a=p` show the picture, the page draws one blank row where Rex keeps four. The placeholders come out
as 8 replacement boxes a row in grey, with their marks above them: stray glyphs where the picture should be, on the
right rows, since the program prints them as text. The text after a picture lands too high, and the prompt with it.
The page threw no errors. Screenshots were taken in a scratch folder, looked at and deleted.

xterm.js 6.0.0 parses an APC and drops it; it has no way to register an APC handler. One box run in four, the first, which didn't
count the messages, matched Rex; its cause wasn't found. The drift was measured only for pictures that move the cursor. A program that places
them with `C=1` or at absolute positions would leave the rows right and still show nothing.

## Step 4: the snapshot

A fresh stream's snapshot grew from 1,204 bytes before the picture to 18,637 after it (17,433 more; the picture is
16,384 bytes of RGBA). A 64-byte run of the picture's pixels is in it as RGBA, not as RGB or base64. **Rex's
snapshot keeps the decoded picture.**

Brief 18's binding decoded both cleanly: the source offset was the marker's offset, and the decoded rows from `IMG-T`
equal Rex's (5, 6, 11, 12, 17), since the snapshot carries the cells and the cursor. It can't list the picture.
Brief 18's wasm exports the 22 `ghostty_kitty_graphics_*` and image functions, but its build has `KITTY_GRAPHICS`
off: the decoder reports 0 images and no image steps, and `ghostty_terminal_get(KITTY_GRAPHICS)` answers
`UNSUPPORTED`. The header says that count is zero in such a build, so this proves nothing about placements. Both
prebuilt files of the `tip` fetched on 2026-12-17 (1.1.1-dev+96dfdb4), `ghostty-vt.wasm` and `ghostty-vt-small.wasm`,
have Kitty graphics off too. Built from source with them on (brief 29), the same commit lists the picture's placements
and follows the stream with Rex's rows.

Written the stream that followed the earlier snapshot, the same build put `AFTER-T` at 2, `IMG-P` 3, `AFTER-P` 5,
`IMG-U` 6 and `AFTER-U` 11, as xterm.js does.

## Step 5: what a shell and an editor print

`probe.ts shell`: the owner's login shell (bash, with its startup files), an empty line for a fresh prompt, `ls` of a
temporary folder, and vim 8.2 (`vi`) opening and closing a file there. Kinds and counts only, from 2,458 bytes after
the snapshot; whether xterm.js 6.0.0 handles each is read from its own source.

| Kind | Count | xterm.js 6 |
| --- | --- | --- |
| `OSC 0` (title, from the prompt) | 3 | yes; the page shows no title |
| `OSC 10`, `OSC 11` (vim asks for the colours) | 1 each | yes, but Rex answers |
| `CSI ? 2004 h` and `l` (bracketed paste) | 4, 5 | yes |
| `CSI ? 1049 h` and `l`, `? 1 h` and `l`, `? 1004 h` and `l`, `? 12 h` and `l` | 1 each | yes |
| `CSI ? 25 h` and `l` | 3 each | yes |
| `CSI > 4 m` (modifyOtherKeys, set and reset) | 3 | no; Rex encodes the keys |
| `CSI 22 t`, `CSI 23 t` (title stack) | 2 each | parsed, a no-op: the page sets no `windowOptions` |
| `CSI 6 n`, `CSI > c`, `CSI ? 12 $ p` (vim's queries) | 2, 1, 1 | yes, but Rex answers |
| `DCS zz`, `CSI 0 % m` (vim's probes, each followed by a cursor report) | 1 each | no |
| `ESC =`, `ESC >` (keypad modes) | 1 each | yes |

None of these came: OSC 7 (no in xterm.js), OSC 8 (yes), OSC 52 (no, without the clipboard addon), OSC 133 (no),
the Kitty keyboard push and pop (no), synchronized output `?2026` (yes), any APC. Rex adds no shell integration
to this bash, so no prompt marks. This is one bash and one vim, not what Rex allows: `xterm-rex` advertises 2026 and
OSC 52, and a program such as Neovim would push Kitty keyboard flags.

The page never sends xterm.js's own answers to queries, so its "yes" for them changes nothing.

## Cell widths in the page (brief 28, 2026-12-21)

xterm.js counts by Unicode 6 unless told otherwise, and Rex's terminal (Ghostty) counts emoji two cells wide, so a row
with an emoji came out one cell off on the page and the shell's redraws landed on the wrong cells. The page now loads
`@xterm/addon-unicode11` 0.9.0 (pinned exactly) and sets `unicode.activeVersion` to `"11"` (`web/src/features/terminal/widths.ts`,
called in `Terminal.tsx`). Not the graphemes addon: it is still marked experimental.

How it was measured: in an `oriel-test-` session a script printed `K` and one test string 200 times, and the terminal
wrapped the row where its cells ran out; the copies on the first row give the width, `(cols - 1) / copies`, on the page
(its row text) and in `rex capture` of the same 115-column block. `rex capture` gives text, not cell positions, so this
is the way to read widths from it. Cells per character, Rex against the page:

| Character | Rex | Page before (Unicode 6) | Page after (Unicode 11) |
| --- | --- | --- | --- |
| `a` | 1 | 1 | 1 |
| 😀 | 2 | 1 (off) | 2 |
| 日本 | 4 | 4 | 4 |
| `e` + U+0301 (combining acute) | 1 | 1 | 1 |
| ✔ | 1 | 1 | 1 |
| 👍🏽 (thumbs up, skin tone) | 2 | 2 | 4 (off: 2 + 2) |
| 👨‍👩‍👧 (ZWJ family) | 2 | 3 (off) | 6 (off: three emoji at 2) |

The whole row `a😀b 日本 e\u0301 ✔ 👍🏽 👨‍👩‍👧 |` is 22 cells in Rex (the sum of its parts; 5 copies fit 115 columns), 21 on the
page before and 27 after, so the `|` lands one cell left of Rex's before, and five to its right after. What the page
now gets right: emoji, CJK, combining marks and the check mark. What stays off: a skin-tone sequence and a ZWJ
sequence, which Ghostty draws as one glyph (grapheme clusters) and Unicode 11 widths count piece by piece; the skin
tone was right before only because Unicode 6 gave the emoji one cell and the modifier one. They need the graphemes
addon, which moves with imbatranimOS's blocked todo when it drops its experimental mark. Plain emoji are far more common
in a shell than either sequence. Readline's redraw, checked on the test container on 2026-12-21: the line
`: a😀b 日本 e\u0301 ✔ |` pasted at a bash prompt, four Left presses, `X` typed, End, `Z` typed, came out the same on the
page and in `rex capture` (`: a😀b 日本 éX ✔ |Z`); the page's cursor sat after `Z` (`rex capture` gives text, not the
cursor).

JS cost, gzipped: the terminal's chunk 118,247 to 126,947 bytes (+8,700), the total 279,250 to 287,946, the main entry the same.
