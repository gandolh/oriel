# Task 19: Spike: Kitty images, and what Rex tells programs

**Depends on:** [18](../done/18-spike-libghostty-vt-for-the-mirror.md), for step 4 only: its binding reads the snapshot.

**Builder:** Opus: Kitty protocol probes, a browser check and brief 18's hand-written wasm binding.

**Before you start:** run `brief-board guide`.

## Context

Oriel's page draws terminals with xterm.js, which has no Kitty graphics and no OSC 133 prompt marks. Rex is built on Ghostty and answers the programs in its sessions itself. If Rex tells a program it can show pictures, the program sends them, and Oriel draws nothing in their place. leaf, a terminal reader for PDFs, Markdown and diffs that hooks into Rex's command palette, says its custom fonts work "when the terminal supports direct Kitty graphics, including Rex and Ghostty".

[open-questions.md](../../wiki/open-questions.md) lists the wider question as unchecked: what Rex answers a program that asks, and what a shell or editor in Rex prints that xterm.js drops. This spike answers it with probes in a test session. If programs do send pictures Oriel loses, showing them needs libghostty in the browser as well, which would be a later spike. The planned page shell brief also needs these answers.

## What is known (checked 2026-12-12)

- Rex 1.0.1's protocol document (`GET /llms.txt` on its socket) says nothing about Kitty graphics, sixel or the `TERM` it sets. It names `extra_kitty_keyboard` for `terminal.format`, and its `resize` message carries `cell_width_px` and `cell_height_px` (0 when unknown).
- After the snapshot, the stream is "everything the terminal's program writes" with rex1 messages placed in it ([rex-api.md](../../wiki/rex-api.md)), so an image's bytes should reach Oriel unchanged. Nobody has checked.
- xterm.js ignores a sequence it doesn't know. The page's terminal is in `web/src/features/terminal/`.
- Keys go through Rex's `client.key`, which encodes the Kitty keyboard protocol correctly (`upstream-reference:docs/phase0-result.md`), so typing is not part of this spike.
- leaf, kitty's `kitten` and other image tools aren't installed here, and they aren't needed: the probes send what an image program sends.

## Decisions

All settled. None is open.

- **Raw probes.** Small scripts run in sessions labelled `oriel-test-`. Install no image program.
- **Screenshots stay out of git.** They show the real prompt. Take them in a scratch folder outside the repo, delete them afterwards, and describe in the page what they showed.
- **The browser check runs as brief 08's does**: the built server on `127.0.0.1:7695` with a temporary secret file, and Chromium through Playwright installed in a scratch folder (`corpus/verify/08-terminal/README.md`). Never the stable service.

## Files you OWN

- `corpus/verify/19-terminal-features/`: the probe scripts and a README saying how to re-run them. No captured terminal output and no screenshots.
- `corpus/wiki/terminal-features.md` (new)
- `corpus/wiki/open-questions.md`, `corpus/wiki/terminal.md` (a link to the new page), `corpus/wiki/rex-api.md` (facts only), `corpus/wiki/status.md`, `corpus/log.md`, `corpus/index.md` (through `bash corpus/lint.sh --index`)
- `corpus/todos/images-in-the-browser.md` (new, only if step 3 finds pictures lost)

## Files you must NOT touch

- `server/src/`, `web/src/`, `shared/src/`, `package.json` and the lockfile
- Any Rex session not labelled `oriel-test-`. Never restart Rex.

## Steps

1. **What Rex tells a program.** In an `oriel-test-` session, record these variables of the environment a program sees, and no others: `TERM`, `COLORTERM`, `TERM_PROGRAM`, `TERM_PROGRAM_VERSION`, and any `KITTY_*` or `GHOSTTY_*`. Then send each query below, each followed by DA1 (`ESC [ c`) to mark the end of the reply, and record the reply bytes in hex:
   - the Kitty graphics query `ESC _ G i=31,s=1,v=1,a=q,t=d,f=24;AAAA ESC \`
   - XTVERSION (`ESC [ > q`), DA1, and DA2 (`ESC [ > c`); DA1's attribute `4` means sixel
   - the Kitty keyboard query (`ESC [ ? u`)
   - the cell and window size reports (`ESC [ 16 t`, `ESC [ 14 t`)
2. **A picture through the stream.** Send a small PNG by direct transmission and show it (`a=T,f=100`, base64, chunked with `m=1` past 4,096 bytes). Then place it again by id (`a=p`), and once more with Unicode placeholders (`U=1`). With a probe built like `corpus/verify/01-rex-from-a-container/stream.mjs`, count the APC `G` sequences and their bytes on the data stream, and record whether Rex changes them.
3. **What Oriel shows.** Open that session in the page as the browser check above runs it, and record what is drawn where the picture should be: blank cells, stray text or nothing. Record whether the text after it lands in the right place. Record what `terminal.format` gives for those rows in vt and in text form.
4. **The snapshot.** With brief 18's binding, decode the snapshot of the block showing the picture (open a fresh stream after step 2), and list its images and placements through `ghostty_kitty_graphics_*`. This shows whether Rex's snapshot keeps them. If brief 18 found that its binding can't decode Rex's snapshot, skip this step, say so in the page, and base the verdict on the other steps.
5. **What a shell and an editor print.** Through the data stream, record a login shell's prompt, one command, and `vi` opening and closing a file. Tally every OSC, APC, DCS and private-mode CSI sequence by kind: OSC 7, 8, 52 and 133, the Kitty keyboard pushes and pops, synchronized output (`?2026`), and any others. Record kinds and counts only, never a payload: OSC 7 and titles carry the host, the user and the working directory. Mark which kinds xterm.js 6 handles, from its VT features table.
6. Close every `oriel-test-` session the spike made, and remove the temporary secret's folder.

## Acceptance

- `terminal-features.md` records what Rex tells programs (the variables step 1 names and each query reply, word for word), whether image bytes reach Oriel and in what form, what the page shows, whether the snapshot keeps images, and the tally with xterm.js's support for each kind.
- It gives a verdict: does a program in Rex send pictures that Oriel loses today, and how much it matters. If it does, `corpus/todos/images-in-the-browser.md` captures a spike comparing wterm with `@wterm/ghostty`, ghostty-web, and a renderer of our own over libghostty's render state.
- `open-questions.md` drops the "Terminal features xterm.js lacks" item, `terminal.md` links the new page, `status.md` and `log.md` have the outcome, and `bash corpus/lint.sh` passes.
- `rex ls` shows no `oriel-test-` session the spike made, and no screenshot is in git.

## Owner steps

None.
