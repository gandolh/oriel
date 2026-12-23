# Task 33: What you put into the terminal arrives as you meant it

**Depends on:** none.

**Builder:** Sonnet: one paste rule, one listener, one resend, and their tests.

**Before you start:** run `brief-board guide`.

Filed 2026-12-23 by the third improvements sweep over the estate's repos. The code was read again before filing. Line
numbers are from that day.

## Context

Three things put into the terminal go wrong today. A paste with Windows line ends breaks a command in two, text that
comes without a key press is lost, and a program isn't told that the terminal has the focus when a session opens.

**The paste.** `web/src/features/terminal/input.ts:94` sends the clipboard's text as it is. On Windows, Chrome hands
over `\r\n` line ends. Ghostty's encoder, run from the vendored wasm, turns `a\r\nb` into `a\r\rb` for a plain shell,
and keeps both characters inside a bracketed paste. A clean bash given the encoder's bytes for `printf '<%s>' one \`,
a line end and `  two` printed `<one><two>` with `\n`. With `\r\n` it printed `<one>` and then `bash: two: command not
found`, bracketed or not. So the first half of a command runs without the rest. xterm.js's own paste handles this, and
the page goes around it. The message box is a textarea, which has `\n` already.

**Text without a key press.** The emoji panel, dictation and some input methods fire one `input` event of type
`insertText` and no usable key. `web/src/features/terminal/Terminal.tsx:227-231` listens for keys, `paste` and
`compositionend` only, and xterm.js's `onData` is never sent. In headless Chromium an inserted "😀 hello" reached
nobody and stayed in xterm.js's hidden textarea.

**The focus.** `Terminal.tsx:251-252` starts the connection and focuses the terminal at once. The socket isn't open
yet, so the focus message is dropped and never sent again. A program that asked for focus reports hears nothing until
the owner clicks away and back.

Not checked: a real Windows clipboard, and whether Rex drops the `\r` itself. The change is right either way.

## Decisions

All settled. None is open.

- **A paste's `\r\n` and lone `\r` become `\n` before the size check.** The encoder then writes what each program
  expects.
- **An `input` event of type `insertText` is sent as `input`, like a finished composition.** Not while a composition
  is open: Chrome on Windows can fire `insertText` just before `compositionend`, and the text must go once. A flag set
  on `compositionstart` and cleared on `compositionend` decides, with `isComposing`.
- **The hidden textarea is emptied after such text**, so it doesn't pile up.
- **Focus is said once per socket, at its first snapshot**, when the page has the focus and the terminal's textarea is
  the active element. That also covers a reconnect after Oriel restarted. A later snapshot on the same socket says
  nothing.
- **The typing listeners move into one function that takes the pane and the `TerminalInput`.** No test mounts
  `Terminal.tsx`: with its `paste` or `compositionend` listener removed, every test still passed. The function can be
  tested in jsdom with a plain textarea.

A trial of the first four on a copy worked in Chromium. A composition committed through the browser's input method
calls was sent once.

## Files you OWN

- `web/src/features/terminal/input.ts`, `web/src/features/terminal/Terminal.tsx`, a new file beside them for the
  listeners, and their tests
- `corpus/wiki/terminal.md`

## Files you must NOT touch

- `server/`, `shared/`, `web/src/features/compose/`, `web/src/features/terminal/keyboard.ts`

## What to do

1. Move the `keydown`, `keyup`, `paste`, `compositionend`, `focusin` and `focusout` listeners into the new function.
   Behaviour stays the same.
2. Write the tests below and see the new ones fail.
3. Add the three changes.
4. Update the keys table and the focus paragraph in `corpus/wiki/terminal.md`.

## Acceptance

- Pastes of `a\r\nb` and `a\rb` are sent as `a\nb`. A paste of exactly 32 KiB after the change of line ends still
  goes.
- `insertText` with "😀" sends one `input` message. The order `compositionstart`, `insertText`, `compositionend` sends
  one, not two. A plain key press sends its key and no `input`.
- Opening a session with the terminal focused sends one focus `in`. A second snapshot on the same socket sends none, a
  reconnect sends one, and a page in the background sends none.
- The tests fail when any one listener is removed.
- `npm run check` exits 0. Deploy step: `npm run service:update`, the owner's. After it, the owner pastes two lines
  from a Windows program and picks an emoji with the Windows panel.

## Outcome (2026-12-24)

- A paste's `\r\n` and lone `\r` become `\n` before the size check. Text inserted without a key is sent as `input` outside a composition, and the hidden textarea is emptied. Each socket's first snapshot says the focus when the page has it.
- The typing listeners are in `web/src/features/terminal/typing.ts`, with `sayFocusAtFirstSnapshot` beside them, driven in jsdom with a plain textarea and, for the focus, a real `ViewerConnection` over a fake socket.
- Acceptance: each line is a test. Removing any one of the listeners fails one. `npm run check` exit 0.
- Not done: no real Windows clipboard or emoji panel, and no browser walk. The two calls in `Terminal.tsx` that wire the focus have no test.
- Owner step: `npm run service:update`, then paste two lines from a Windows program and pick an emoji with the Windows panel.
