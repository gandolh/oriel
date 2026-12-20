# Task 22: A message box under the terminal

**Depends on:** [15](../done/15-the-mouse-and-the-wheel-in-the-terminal.md), which changes `Terminal.tsx` too.

**Builder:** Opus: it sends text to the owner's live terminals.

**Before you start:** run `brief-board guide`.

## Context

The owner asked for a box under the terminal to write commands or messages for Claude in, like the prompt box in chat apps or in VS Code's Claude extension. Text is written and edited in the box, then sent to the terminal in one go. Typing in the terminal keeps working as it does now. The box's top edge is also the floor the avatars walk on ([23](../done/23-avatars-on-the-message-box.md)).

## What is known (checked 2026-12-12)

- The viewer socket already sends `paste { text }` (1 byte to 32 KiB; Rex's `block.event` paste) and `key` (Rex's `client.key`) ([viewers.md](../../wiki/viewers.md)). A program that turned on bracketed paste gets the text bracketed, so Claude Code takes several lines as one message.
- Before a key or a paste, the page claims the block when its size doesn't fit the pane (`sizes.ts`, [terminal.md](../../wiki/terminal.md)). The box sends through the same path, so it claims the same way.
- The page's terminal is in `web/src/features/terminal/`. xterm.js knows whether the alternate screen is up (`buffer.active.type`).
- Oriel's own keys will sit behind a Ctrl+B prefix, in the planned management brief ([decisions.md](../../wiki/decisions.md)).

## Decisions

All settled. None is open.

- **Where:** a box under the terminal, the full width of the terminal's pane, with the avatars' strip between the two (owner, 2026-12-12). It starts one line high and grows to 6 lines, then scrolls.
- **Sending:** Enter sends, and Shift+Enter starts a new line, as in chat apps. Follow the web-platform skill's Enter-to-send guide: an Enter that ends an IME composition never sends. Sending is a `paste` of the text, then an Enter `key`, to the focused block of the open session, through the viewer socket. Empty text sends nothing. Text over 32 KiB is refused in the box with a message, never cut.
- **Typing in the terminal stays.** Clicking the terminal focuses it, and clicking the box focuses the box. Escape in the box gives focus back to the terminal. A key to reach the box goes in the management brief's Ctrl+B layer.
- **Full-screen programs:** while the block shows the alternate screen and no program in it has reported a status (vim, less, htop), the box is disabled and says the program takes keys directly. A program that reports its status, as Claude Code does, keeps the box whichever screen it draws on, and so does anything on the main screen, such as a shell. Until brief 20's feed is on the page, the status part reads as "none reported".
- **History:** Up and Down on the box's first and last line walk the texts sent from this page, per session, at most 100. Kept in memory only, never stored: a box can hold a password typed for `sudo`.
- **Off switch:** beside the page's theme switch, never on the box itself. Hiding the box (stored in `localStorage`) gives the terminal its rows back.
- **Look:** a Base UI field styled to the page's tokens (follow the base-ui skill), with a placeholder that says Enter sends and Shift+Enter adds a line. The page shell brief restyles it later with everything else.

## Files you OWN

- `web/src/features/compose/` (new)
- `web/src/App.tsx` and the page's layout styles (the terminal, the strip's slot and the box, stacked)
- `web/src/features/terminal/` only to share the viewer connection and the claim with the box
- `corpus/wiki/message-box.md` (new), `corpus/wiki/terminal.md`, `corpus/wiki/glossary.md` (message box), `corpus/wiki/status.md`, `corpus/log.md`, `corpus/index.md`

## Files you must NOT touch

- `server/`, `shared/`: the viewer protocol already carries what the box sends
- Any Rex session not labelled `oriel-test-`

## Acceptance

- Tests: Enter sends one paste then one Enter key; an Enter ending a composition doesn't send; Shift+Enter adds a line; empty text sends nothing; text over 32 KiB is refused; the box claims the block before sending only when the sizes differ; it is disabled on the alternate screen; history per session, with nothing in `localStorage` but the off switch.
- A browser check in Chromium, as brief 08's runs (`corpus/verify/08-terminal/`), against the real Rex in an `oriel-test-` session: `echo hello` sent from the box runs in a shell; two lines sent to `cat` arrive as two lines; Escape returns focus to the terminal and typing there still works; with `less` open the box is disabled. Screenshots stay in a scratch folder outside the repo and are deleted afterwards.
- `npm run check` passes.

## Owner steps

- `npm run service:update`, then try the box on a Claude Code session.

## Outcome (2026-12-17)

Built as decided. The previous builder's six notes on the ticket (2026-12-16) held, and each shaped the build.

- `web/src/features/terminal/`: `TerminalInput.submit(text)` sends a claim when the sizes differ, one `paste`, then
  the `enter` key pressed and released, and scrolls to the bottom; false with nothing more sent when the paste didn't
  go. `TerminalView` hands out a link through `onLink` (`submit`, `focus`, `alternate`, `onAlternateChange`, the last
  from `buffer.onBufferChange`), null on cleanup, through `useEffectEvent` so an unstable callback can't reconnect
  the terminal ([terminal.md](../../wiki/terminal.md)).
- `web/src/features/compose/`: the box (`MessageBox`), its keys, its history (per session, 100, module memory only),
  `refusal()` for the limits, and the off switch (`MessageBoxSwitch`, `useMessageBoxShown`, `localStorage`
  `oriel.messageBox`). It declares its own `MessageTarget`; `App.tsx` wires the terminal's link to it, so compose
  never imports the terminal. New Base UI wrappers `TextArea` (Field with a textarea through `render`) and `Switch`
  ([message-box.md](../../wiki/message-box.md)).
- `web/src/App.tsx`: the terminal in a `flex-1` wrapper, the avatars' strip slot (an 8 px gap until they come), then
  the box, keyed by session and block; the switch beside the theme switch.
- The 32 KiB rule counts UTF-8 bytes (never fewer than the UTF-16 units the server counts) and also measures the
  escaped JSON message against 64 KiB, so a text of line breaks or backslashes under 32 KiB can't close the socket.
- Calls the brief left open, made here: empty means `""` (no trimming; spaces are sent as written); a failed send keeps
  the text and the history doesn't take it; when the alternate screen comes up while the box has the focus, the focus
  moves to the terminal; Up, Down and Escape are the input method's during a composition; a **Send** button beside the
  box, as the web-platform guide on Enter-to-send asks; a note line under the box always reserved, so a note never
  resizes the terminal; the textarea's height measured from `scrollHeight` (one to six lines) rather than
  `field-sizing`; a half-written text is dropped when the session changes, the history kept.
- `corpus/verify/22-message-box/browser-check.mjs` (a folder the brief didn't list; brief 15's sits beside it): 12 of
  12 checks passed in Chromium against the real Rex 1.0.1 in an `oriel-test-` session on 7692: `echo hello` from the
  box ran; two lines to `cat -n` arrived as two lines; Escape gave the terminal the focus and typing there worked;
  `less` from the box disabled it with its note and moved the focus, still after a reload; `q` brought it back;
  hiding the box gave the terminal 4 rows (37 to 41); no page errors; Rex's session list unchanged. Screenshots were
  looked at in a scratch folder outside the repo and deleted.
- `npm run check`: exit 0, 57 test files and 494 tests (53 and 461 before: 4 files and 33 tests more).
