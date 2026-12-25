---
summary: The page's terminal as built by brief 08 on 2026-12-09. A plain list of Rex's sessions (pushed over the events socket since brief 20 on 2026-12-18, read every 5 s before, a session made with an optional label and an idempotency key, opened by attaching it) and the chosen session's focused block live in xterm.js 6 over the viewer socket. Keys are caught before xterm.js and sent as Rex client.key objects; copy and paste follow Windows Terminal; the block is claimed only before typing when its size doesn't fit the pane; the socket reconnects after 1, 2, 4, then 10 s and stops when the block closes. The mouse and the wheel follow Windows Terminal (brief 15, 2026-12-16): the program gets them while it asks for the mouse, Shift selects, the wheel turns into three arrow keys a notch in a full-screen program that doesn't ask. The message box under it (brief 22, 2026-12-17) sends through the terminal's link. Kitty pictures are dropped and shift the rows after them (brief 19, terminal-features.md). The sessions routes, the key mapping, what the browser keeps, the tests and the browser checks. Brief 31 (2026-12-22) draws the Kitty pictures programs show, on a canvas over the text, with the cursor moved past them as Ghostty moves it.
updated: 2026-12-25
---

# The terminal

Code: `web/src/features/sessions/` (the list, the form, opening) and `web/src/features/terminal/` (the view and
its plain modules); the routes are `server/src/features/sessions/`, the contract `shared/src/sessions.ts`. The
socket underneath is in [viewers.md](viewers.md). The page shell around it (Rex for Mac's look, the sidebar,
tabs) is brief 09.

## Sessions

| Route | Does | Answers |
| --- | --- | --- |
| `GET /api/sessions` | Rex's sessions, from the session model | `{ sessions: [{ id, label }] }` |
| `POST /api/sessions` | `session.create` with one window holding a `com.superlogical.terminal.shell` block, the optional `label` (at most 128 characters) and the `idempotencyKey` (16 to 128 of `A-Z a-z 0-9 _ -`) | `{ id, blockId }` |
| `POST /api/sessions/:sessionId/attach` | `SessionModel.attach`, then the session's view | `{ id, label, blockId }`: the active window's focused block, or null |

All three sit behind the access gate. Rex not connected is 503 (`unavailable`), `session_not_found` 404, a
`conflict` from Rex 409 with Rex's message, and anything else Rex refuses is logged and answered 500. Attaching
is a POST because it changes Rex's state; no GET in Oriel does ([access.md](access.md)).

The page keeps the list from the events socket ([session-status.md](session-status.md)); until 2026-12-18 it
read `GET /api/sessions` every 5 seconds, a route kept for scripts. Making a session needs no extra read: Rex's
`session_created` reaches the socket. The form keeps one idempotency key until a session is
made (or the label changes), so trying again after a lost answer makes one session, not two. Opening a session
attaches it, says `seen` and shows that block; a focus change made later by another client doesn't move the page (brief 09
follows it). A click on the open session attaches again and keeps the terminal; when the answer has no block, the
notice line says "This session has no block to show." (brief 38). A refused attach says nothing. A block made by
`session.create` has no owner, so its size follows the pane at once.

## The view

xterm.js 6 with the WebGL addon, falling back to the DOM renderer when WebGL is missing or its context is lost;
5,000 lines of scrollback; the fit addon only measures the pane (`proposeDimensions`, bounded 1 to 1000). The
terminal is a lazily loaded chunk (501 KB, 132 KB gzipped), so the sign-in page doesn't load xterm.js. The font is
the page's mono token at the small size.

A `snapshot` resets the terminal, sizes it and writes `data`; binary frames are written in order; `resize`
resizes it. Each waits until xterm.js has read what came before it. A line above the terminal says `Connecting…`, `Rex is opening the block…`, that the program exited
(with its code), that the page is trying again in N seconds, or why it stopped. An `error` from Oriel shows
beside it, on the notice line, for 10 seconds; a line said again gets its 10 seconds again.

**Counts in the browser.** The page's terminal gets the server mirror's bounds (`bounded-counts.ts`): scroll and
line counts lowered to the rows, tab counts to the columns, an oversized repeat dropped. xterm.js's public
`parser.registerCsiHandler` hands a handler a copy of the parameters, so this hooks the core's parser, which
hands the live ones, as the server does; the module throws if a later xterm.js loses the hook.

**Colours.** Rex's theme for the block (`snapshot.theme`, `theme`) is applied as it comes: foreground,
background, cursor, the 16 colours and any further ones as `extendedAnsi`. What Rex leaves out, or all of it
until Rex sends one, comes from the page: the frame's surface and ink colours and the focus token for the
selection (xterm.js makes an opaque selection colour 30% opaque). The page's colours follow the theme switch.

## Pictures

The page draws the Kitty pictures programs show (brief 31, 2026-12-22). Everything written to xterm.js goes through
`pictures.ts`. xterm.js drops APC strings, so each `ESC _ G` becomes the DCS string `ESC P G`, which xterm.js hands to a
handler in order with the text, and it waits while the handler decodes a picture.

- **Rows.** The cursor goes past a picture by Ghostty's rule, so the rows are Rex's. The server's wasm is the judge: the
  tests put the same bytes through it and through the page, and compare rows, cursor and places.
- **Drawing.** One canvas over the text, which the mouse goes through, painted again when xterm.js draws. A picture stays
  on its line in the history. xterm.js's decorations weren't enough: they don't show on the alternate screen, and they go
  when their first row leaves the history or is erased.
- **What it takes:** pictures in the stream itself, as PNG, RGB or RGBA, plain or zlib, whole or in pieces; shown at once
  or later by id or number, relative to another, or through placeholder characters; every form of delete.
- **Limits, the server copy's:** 16 MiB of pictures for each of the two screens, those shown nowhere going first and then
  the oldest; a piece up to 64 KiB; a side up to 10,000 pixels. A picture's size is read before it is decoded, and
  unpacking stops at the limit. What the copy refuses draws nothing here either.
- **Cell size.** A picture sent without a size in cells covers as many as its pixels fill, in Rex's cell of 8x16. Where
  Rex's cell has another size, the `snapshot` and `resize` messages say so in `cell`.
- **Cost.** The terminal's chunk grew by 5.0 KB gzipped (126,947 to 131,946 bytes). A 14.8 MB picture shows about 4 s
  after the program prints it, and 2.5 to 6 s after the terminal is opened again, on a busy laptop.
- **Not as in Rex:** an animation shows its first frame; a picture meant to go under the text covers it; with two
  placeholder places of one picture the first counts, since xterm.js doesn't give the underline colour that tells them
  apart; and one that scrolls off the alternate screen is gone, where Ghostty keeps it at the top.

## Keys

The terminal's frame catches `keydown` and `keyup` in the capture phase, before xterm.js's textarea sees them,
and sends Rex `key` messages; xterm.js's `onData` (its own key bytes and its replies to queries) is never sent.

| Event | Goes |
| --- | --- |
| Ctrl+C with a selection, Ctrl+Shift+C | Copies the selection (`navigator.clipboard.writeText`) and clears it; nothing is sent |
| Ctrl+C with nothing selected | The key, so the program gets an interrupt |
| Ctrl+V, Ctrl+Shift+V | Kept from xterm.js but not prevented: the browser fires its `paste` event, which the page sends as `paste` (right-click Paste takes the same path). No clipboard-read prompt. `\r\n` and a lone `\r` become `\n` first, or Windows line ends would split a command in two (brief 33). A paste over 32 KiB of UTF-8, or whose JSON message passes 64 KiB once escaped, is not sent (the socket would close for good): the block isn't claimed, the terminal doesn't scroll, and the notice line says "Not sent: the text is 40.0 KiB, and Oriel sends at most 32 KiB at once." for 10 s; it is not split, since a program with bracketed paste would get several pastes (brief 27, 2026-12-21) |
| A composition (`isComposing`, `Process`, `Dead`) | Left to xterm.js, which draws it; the finished text (`compositionend`) is sent as `input`, under the same limits as a paste: over them nothing is sent or claimed, and the notice line gives the same sentence (brief 36) |
| Text with no key press (the emoji panel, dictation): an `input` event of type `insertText` outside a composition | Sent as `input` under the same limits, and the hidden textarea is emptied (brief 33). Inside a composition it is left alone, since Chrome on Windows can fire it just before `compositionend` |
| Anything else | `key` with `action` `press` or `repeat`, and `release` on keyup for a key whose press was sent |

The key object: `key` is `KeyboardEvent.code` in Rex's snake case (`KeyA` → `key_a`, `Digit1` → `digit_1`,
`F5` → `f5`, `NumpadEnter` → `numpad_enter`, `LaunchApp1` → `launch_app_1`), `unidentified` for a code not in Rex's
list. `mods` in Rex's order (`shift`, `ctrl`, `alt`, `super`, `caps_lock`, `num_lock`, then the `_side` names for a
right-hand modifier, tracked from its own key events). `text` is the printable character typed, empty for a
release and for a Ctrl, Alt or Meta chord; AltGr reads as `ctrl+alt`, types text and lists `ctrl+alt` in
`consumed_mods`; `shift` is consumed when it changed the character. `unshifted_codepoint` comes from
`navigator.keyboard.getLayoutMap()` where the browser has it (Chrome, Edge; read again on each focus), else
from the code for letters, digits and space, else the unshifted key, else 0. `composing` is always false: the
page never sends half a composition. A key other than a modifier scrolls the terminal to the bottom.

**What the browser keeps.** In a Chrome or Edge tab, Ctrl+W, Ctrl+T and Ctrl+N never reach the page
([decisions.md](decisions.md)); Oriel's own keys will be a Ctrl+B prefix (the planned management brief). Which other Ctrl keys
reach the terminal in a tab, and whether Ctrl+Shift+C copies or opens the browser's inspector, is the owner's
check on their machine ([open-questions.md](open-questions.md)).

## The mouse and the wheel

Built by brief 15 on 2026-12-16 (`mouse.ts`), on Rex's `mouse` and `wheel` events ([rex-api.md](rex-api.md)). Whether a
program asks for the mouse is xterm.js's `term.modes.mouseTrackingMode`, read from the same output as the screen (a
reload gets it back from the snapshot); Rex writes each report the way the program asked, so the page never encodes one.

| What | Goes |
| --- | --- |
| A press while a program asks for the mouse, Shift not held | `mouse` `press` at the cell under the pointer, after a claim if the sizes differ (as a key's); its drag and release follow to the program wherever the pointer goes, even if Shift goes down meanwhile |
| A press with Shift, or with no program asking | Left to xterm.js, which selects; nothing is sent, nothing claimed |
| A move | Only during a drag the program owns and asks for (1002 or 1003), or over the screen under 1003; one per cell, at most 60 a second, the newest waiting one sent at the next slot and dropped when the button comes up |
| A right click the program got | The browser's menu stays shut |
| Back, forward and other buttons | Left to the browser |
| The wheel while a program asks for the mouse | One `wheel` a notch, at the cell under the pointer |
| The wheel in a full-screen program that doesn't ask | Three `arrow_up` or `arrow_down` keys a notch, as `key` messages (press and release), so Rex writes them as the program set its cursor keys |
| The wheel at a prompt | Left to xterm.js, which scrolls the page's history |
| The wheel with Shift held | Left to xterm.js and the browser; nothing goes to the program |
| Ctrl and the wheel | Left to the browser, which zooms |

A notch is a wheel event of 50 pixels or more (Chrome sends about 100), 3 lines (Firefox) or a page; each such event
counts one notch at least and five at most, and a trackpad's smaller pixel deltas add up to 100 a notch. Scrolling and
selecting never claim. The buttons are left, middle and right; the modifiers Shift, Ctrl, Alt and Meta (`super`).

## The link for the message box

`TerminalView` hands the rest of the page a link through `onLink` once its effect has set the terminal up, and null
when it goes: `submit(text)`, `focus()`, `alternate()`, `onAlternateChange(listener)` and `say(line)`, which shows a
line on the notice line; the box doesn't use it. `submit` is `TerminalInput.submit`: a claim when the sizes differ, as
before a key, then one `paste` and the `enter` key pressed and released, and a scroll to the bottom; false, with nothing
sent, when the socket isn't open. The alternate screen is xterm.js's `buffer.active.type`, followed through
`buffer.onBufferChange`. The box that uses it is in [message-box.md](message-box.md).

## Focus, sizes and leaving

**Focus.** The textarea's focus and blur send `focus { action: "in" | "out" }`, which Oriel forwards to
`block.event` ([viewers.md](viewers.md)); a blur also forgets the pressed keys, whose releases won't come.
The focus taken as a session opens comes before the socket is open, so each socket's first snapshot says `in`
again when the page has the focus and the terminal's textarea is the active element (brief 33). `typing.ts`
holds these listeners. A page that is reloaded, closed or killed says nothing: the server sees its socket close and
says `out` for it (brief 37), so after a reload the program hears that the focus went and came back.

**Sizes and claiming** (`sizes.ts`). The terminal always has the block's size. When the pane's fitted size
changes, or a snapshot or `resize` arrives, the page asks for the pane's size with `resize` and no claim, once
per size; Rex applies it while Oriel owns the block or no client does. Before a key, a paste or composed text,
if the fitted size still differs from the block's, the page first sends `resize` with `claim: true`, once per
pair of sizes. Looking never claims. A fresh snapshot makes both to be asked again.

**Reconnecting** (`closes.ts`). 1000 is the page's own close. 1001, 4001 and a drop reconnect after 1, 2, 4, then
10 s at most, counted from the last snapshot, with the key read again. 4000 says "This block closed." and stops;
1008, 1009 and 4002 say why and stop. A session or block that Rex no longer has is closed with 4000 too, when
the stream starts over and gets a 404 (brief 35).

**Leaving.** While the terminal is connected or trying to be, closing or reloading the tab asks first (the
browser's `beforeunload` prompt).

## Not built

- Touch gestures: a phone isn't a target of this page. The horizontal wheel and buttons past the third aren't sent.
- Asking before a picture from a file shows. Rex reads the file itself and sends the picture on like any other
  ([open-questions.md](open-questions.md)). A login shell and vim print nothing else the page needs
  ([terminal-features.md](terminal-features.md), brief 19, 2026-12-17).

The page counts cell widths by Unicode 11 (`@xterm/addon-unicode11`, brief 28, 2026-12-21), so an emoji is two cells as in Rex; skin-tone and ZWJ sequences still differ ([terminal-features.md](terminal-features.md)).

## Tests

`npm run check` covers the key mapping (letters, shifted digits, arrows, F keys, the numpad, a Ctrl chord with
empty text, AltGr, the sides, a release, an unknown code), the bridge (copy with and without a selection, paste,
a composition and a dead key, a release only after a sent press), the input glue (claiming once before the
first key when the sizes differ and not when they match, paste from the paste event, a paste of exactly 32 KiB going and one byte more or an escaped message over 64 KiB refused with nothing sent or claimed, the same two sizes for composed text, focus), the size rules,
the close policy, the connection against a fake socket (messages, backoff, stop), the theme mapping, the
bounded counts (`ESC[2147483647S` finishes at once), the session list, the form's idempotency key, opening, the
events socket (brief 20 replaced the polling tests), and the three routes against the fake Rex. Brief 15 added `mouse.test.ts`: the buttons, held buttons and
modifiers, the cell at the screen's edges, the notches (a wheel, lines, a page, a trackpad adding up, the cap), the
move limit with fake timers, and the routes (selection with Shift or no program, a click with its cell and claim,
drags only under 1002, motion only under 1003, the three wheel cases, Ctrl to the browser). Brief 31 added
`pictures.test.ts`, the page against the server's wasm. Brief 38's two in `App.test.tsx` run xterm.js itself in jsdom.
`npm run test:rex` runs the routes against the real Rex in an `oriel-test-` session.

`corpus/verify/08-terminal/browser-check.mjs` runs the page in Chromium against the real Rex: it builds and starts
Oriel on `127.0.0.1` with a temporary secret, signs in with a link code, makes an `oriel-test-` session from the
page, types `echo hello`, interrupts `sleep 30` with Ctrl+C, copies with Ctrl+C and pastes with Ctrl+V, resizes
the window and reads `stty size`, reloads (the tab asks first) and sees the same screen, opens the block from a
second page with WebGL and types from it, destroys the session and sees "This block closed.", and checks Rex's
session list is unchanged. It reads the screen from the DOM renderer, so its first browser has WebGL turned off.
All 14 checks passed on 2026-12-09 in a Linux container with Rex 1.0.1. See the README beside it.

`corpus/verify/15-mouse/browser-check.mjs` does the same for the mouse: in an `oriel-test-` session it runs `cat -v`
after turning on drag reporting in SGR form, then a click, a drag and a notch reach it at the right cells, again after
a reload; Shift and drag copies `printf` and the program hears nothing; one notch moves `less` from line 1 to line 4
and back; the wheel scrolls the history at a prompt. All 10 checks passed on 2026-12-16 in WSL with Rex 1.0.1.

`corpus/verify/31-pictures/browser-check.mjs` checks pictures with WebGL on: the test picture is in its cells at 80 by 24
and 250 by 60, after a reload and in a second tab, a selection goes across it, a clear takes it away and placeholders
show one. All 9 checks passed on 2026-12-22 in WSL with Rex 1.0.1.
