# Task 22: A message box under the terminal

**Depends on:** [15](../done/15-the-mouse-and-the-wheel-in-the-terminal.md), which changes `Terminal.tsx` too.

**Builder:** Opus: it sends text to the owner's live terminals.

**Before you start:** run `brief-board guide`.

## Context

The owner asked for a box under the terminal to write commands or messages for Claude in, like the prompt box in chat apps or in VS Code's Claude extension. Text is written and edited in the box, then sent to the terminal in one go. Typing in the terminal keeps working as it does now. The box's top edge is also the floor the avatars walk on ([23](23-avatars-on-the-message-box.md)).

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
