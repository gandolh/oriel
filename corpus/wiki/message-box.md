---
summary: The message box under the terminal, built by brief 22 on 2026-12-17. Text is written in a box the width of the terminal's pane and sent to the open session's focused block in one go, as one paste and then an Enter key, through the terminal's viewer socket and its claim. Enter sends, Shift+Enter adds a line, an Enter ending a composition never sends; text over 32 KiB of UTF-8, or whose message would pass 64 KiB once escaped, is refused with a message. Disabled while the block shows the alternate screen and no program reports a status. Up and Down walk the texts sent per session (100, in memory only); Escape gives focus back to the terminal; an off switch beside the theme switch is the one thing stored. How it reaches the terminal, the resizes it causes, the seams for the avatars and ui-sdk, and the tests.
updated: 2026-12-24
---

# The message box

Code: `web/src/features/compose/` (the box, its keys, its history, the off switch), the ui-sdk wrappers
`web/src/components/ui/TextArea.tsx` and `Switch.tsx`, and the layout in `web/src/App.tsx`. The terminal it writes to
is in [terminal.md](terminal.md); the socket underneath in [viewers.md](viewers.md).

## Where it sits

Under the terminal, the full width of the terminal's pane, in `main`'s column: the terminal (`flex-1`), the slot for the
avatars' strip, then the box. With the avatars off the slot is an 8 px gap; with them on it is their 48 px strip
([avatars.md](avatars.md)), whose floor is the box's top edge, or the page's bottom when the box is hidden. The box shows only while a session is open, and it is keyed
by session and block, so a half-written text never lands in another session (it is dropped on a switch; the history
stays).

The textarea starts one line high (as high as the buttons) and grows with its text to six lines, then scrolls. Its height
is measured from `scrollHeight` on each change, since `field-sizing: content` isn't in every browser the page keeps
working in. A line under it is always reserved for its notes, so a note never moves the terminal. A **Send** button
beside it does what Enter does, as the web-platform guide on Enter-to-send asks.

**Each new line in the box is a resize.** The box takes its height from the terminal's pane, so the pane's fitted size
changes, the page asks Rex for it (`resize` without a claim, as any pane change does), and the program gets `SIGWINCH`.
A shell and Claude Code redraw; nothing is lost. Hiding the box gives the rows back the same way.

## Sending

| What | Does |
| --- | --- |
| Enter | Sends the text: one `paste { text }`, then the `enter` key pressed and released, as `key` messages; the box empties |
| Shift+Enter | Left to the textarea, which adds a line |
| An Enter that ends a composition | Nothing: `isComposing`, or Safari's late Enter with `keyCode` 229 (the web-platform skill's IME-safe Enter) |
| Empty text | Nothing is sent. Text of spaces is sent as written: the box never trims |
| Over 32 KiB of UTF-8 | Refused: "Not sent: the text is 40.2 KiB, and Oriel sends at most 32 KiB at once." The text stays whole |
| A message over 64 KiB once escaped | Refused the same way: line breaks, quotes and backslashes take two bytes in the JSON, control characters six |
| The terminal not connected | "Not sent: the terminal isn't connected."; the text stays, and the history doesn't take it |

The send goes through the terminal's own input (`TerminalInput.submit`), so it claims the block first exactly as typing
does: only when the block's size differs from the pane's, once per pair of sizes ([terminal.md](terminal.md)). A program
that turned on bracketed paste gets the text bracketed, so Claude Code takes several lines as one message; a program
that didn't (a shell running `cat`) gets the lines as typed. The terminal scrolls to the bottom after a send.

**The limits.** The server's schema counts `paste` text in UTF-16 units (32 Ki) and `ws` refuses a frame over 64 KiB;
either closes the viewer socket for good (1008 or 1009). The box counts UTF-8 bytes, which are never fewer than the
UTF-16 units, so a text it lets through fits both; then it measures the encoded message itself, since 32 KiB of line
breaks is 64 KiB and 26 bytes once escaped. `refusal()` in `web/src/lib/limits.ts` is the one helper, and the terminal's own paste uses it too ([terminal.md](terminal.md)): since brief 27 (2026-12-21) a paste over either limit is refused in the page with the notice line, not sent.

## Full-screen programs

While the block shows the alternate screen (xterm.js's `buffer.active.type`, followed through `onBufferChange`) and no
program in it has reported a status, the box is disabled and its note says "The program on the full screen takes keys
directly: type in the terminal." vim, less and htop are such programs. A shell is on the main screen, so the box stays.
A program that reports its status keeps the box whichever screen it draws on, so Claude Code on the alternate screen
is still written to from the box. `App` passes `statusReported` when the events feed's `reporting` holds the open
block's id (brief 34). A record can outlive its program (a shell without prompt marks), and the box then stays open in
vim; that is accepted.

A click on the open session in the list, while its terminal is connected or connecting, attaches again without taking
the terminal or the box down, so a half-written message stays. It moves to another block only when the session's focus
did. Switching to another session still drops the text.

If the box has the focus when the alternate screen comes up (`less file` sent from the box, the usual way), the focus
moves to the terminal, so the program's keys go somewhere. A reload with the program still open shows the box disabled
again, from the snapshot.

## Focus and history

Clicking the terminal focuses it and clicking the box focuses the box, as any page does. Escape in the box gives focus
back to the terminal (`TerminalLink.focus`); a key to reach the box belongs to the Ctrl+B layer of the management
brief. While an input method composes, Up, Down and Escape are its own.

Up on the box's first line and Down on its last walk the texts sent from this page to that session, newest first, as a
shell does: the first Up keeps what was being written, and Down past the newest gives it back. A repeat of the last text
is kept once, and each session keeps 100. They live in the page's memory (`history.ts`) and are gone on a reload: a box
can hold a password typed for `sudo`, so nothing about the text is ever stored. Editing a recalled text starts the walk
from the newest again.

## The off switch

A **Message box** switch beside the theme switch, never on the box. Off hides the box and gives the terminal its rows
back. The choice is kept in `localStorage` under `oriel.messageBox` (`shown` or `hidden`), the only thing the box stores;
a browser that refuses storage still switches for the visit.

## Seams for the briefs after it

- **The avatars** (built on 2026-12-18, [avatars.md](avatars.md)): the slot in `App.tsx` between the terminal's wrapper
  and the box, and the box's top edge as their floor.
- **ui-sdk** (done on 2026-12-18, [ui-sdk-trial.md](ui-sdk-trial.md)): the box uses its parts only through `TextArea` and
  `Switch` in `web/src/components/ui/`, Base UI's until the trial swapped them, and is `data-agent-hidden` in
  `MessageBox.tsx`.
- **Status:** `statusReported` on `MessageBox`, fed from the session's feed once it reaches the page.
- **The link:** `TerminalView`'s `onLink` hands out `{ submit, focus, alternate, onAlternateChange, say }` and null when the
  terminal goes; `App.tsx` passes it to the box as its `target`. Compose never imports the terminal.

## Tests

`npm run check` covers `TerminalInput.submit` against the real `SizeKeeper` (one paste, then Enter pressed and released;
a claim first only when the sizes differ; no Enter when the paste didn't go), the limits (32 KiB of text through, one byte
more refused, two-byte characters counted as bytes, 32,768 line breaks refused for their escaped message, exactly 64 KiB
through), the keys (Enter, Shift+Enter, a composition's Enter by `isComposing` and by 229, Up and Down only on the edge
lines, Escape, nothing during a composition), the history (per session, repeats, the 100 cap, the walk and its draft) and
the box in jsdom with a fake terminal: Enter sends once and empties it; Shift+Enter adds a line and both lines go
together; a composition's Enter sends nothing; empty text sends nothing; over 32 KiB is refused with the message and kept;
an unconnected terminal keeps the text and the history doesn't take it; Escape focuses the terminal; the alternate screen
disables the box and moves the focus, and a reported status keeps it; the history per session; the off switch kept across
visits; and nothing in `localStorage` but the switch after sending, with nothing in `sessionStorage`.

`corpus/verify/22-message-box/browser-check.mjs` runs the page in Chromium against the real Rex, in an `oriel-test-`
session it makes and kills: `echo hello` from the box runs; two lines sent to `cat -n` arrive as two lines; Escape gives
the terminal the focus and typing there works; the box grows from one line to six with Shift+Enter, then scrolls (36,
56, 136, then 136 px with a scrollbar at seven lines); `less` started from the box disables it, with its note, and the
focus goes to the terminal, still after a reload; `q` quits it and the box comes back; hiding the box gives the terminal
4 more rows at 1280x800. All 13 checks passed on 2026-12-17 in WSL with Rex 1.0.1 (the growth step was added after the
brief closed, the same day, so its outcome note counts 12).
