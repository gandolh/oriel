---
summary: The page's terminal as built by brief 08 on 2026-12-09. A plain list of Rex's sessions (read every 5 s, a session made with an optional label and an idempotency key, opened by attaching it) and the chosen session's focused block live in xterm.js 6 over the viewer socket. Keys are caught before xterm.js and sent as Rex client.key objects; copy and paste follow Windows Terminal; the block is claimed only before typing when its size doesn't fit the pane; the socket reconnects after 1, 2, 4, then 10 s and stops when the block closes. The sessions routes, the key mapping, what the browser keeps, the tests and the browser check.
updated: 2026-12-11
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

The page reads the list every 5 seconds while visible. The form keeps one idempotency key until a session is
made (or the label changes), so trying again after a lost answer makes one session, not two. Opening a session
attaches it and shows that block; a focus change made later by another client doesn't move the page (brief 09
follows it). A block made by `session.create` has no owner, so its size follows the pane at once.

## The view

xterm.js 6 with the WebGL addon, falling back to the DOM renderer when WebGL is missing or its context is lost;
5,000 lines of scrollback; the fit addon only measures the pane (`proposeDimensions`, bounded 1 to 1000). The
terminal is a lazily loaded chunk (459 KB, 119 KB gzipped), so the sign-in page doesn't load xterm.js. The font is
the page's mono token at the small size.

A `snapshot` resets the terminal, sizes it and writes `data`; binary frames are written in order; `resize`
resizes it. A line above the terminal says `Connecting…`, `Rex is opening the block…`, that the program exited
(with its code), that the page is trying again in N seconds, or why it stopped. An `error` from Oriel shows
beside it for 10 seconds.

**Counts in the browser.** The page's terminal gets the server mirror's bounds (`bounded-counts.ts`): scroll and
line counts lowered to the rows, tab counts to the columns, an oversized repeat dropped. xterm.js's public
`parser.registerCsiHandler` hands a handler a copy of the parameters, so this hooks the core's parser, which
hands the live ones, as the server does; the module throws if a later xterm.js loses the hook.

**Colours.** Rex's theme for the block (`snapshot.theme`, `theme`) is applied as it comes: foreground,
background, cursor, the 16 colours and any further ones as `extendedAnsi`. What Rex leaves out, or all of it
until Rex sends one, comes from the page: the frame's surface and ink colours and the focus token for the
selection (xterm.js makes an opaque selection colour 30% opaque). The page's colours follow the theme switch.

## Keys

The terminal's frame catches `keydown` and `keyup` in the capture phase, before xterm.js's textarea sees them,
and sends Rex `key` messages; xterm.js's `onData` (its own key bytes and its replies to queries) is never sent.

| Event | Goes |
| --- | --- |
| Ctrl+C with a selection, Ctrl+Shift+C | Copies the selection (`navigator.clipboard.writeText`) and clears it; nothing is sent |
| Ctrl+C with nothing selected | The key, so the program gets an interrupt |
| Ctrl+V, Ctrl+Shift+V | Kept from xterm.js but not prevented: the browser fires its `paste` event, which the page sends as `paste` (right-click Paste takes the same path). No clipboard-read prompt |
| A composition (`isComposing`, `Process`, `Dead`) | Left to xterm.js, which draws it; the finished text (`compositionend`) is sent as `input` |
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

## Focus, sizes and leaving

**Focus.** The textarea's focus and blur send `focus { action: "in" | "out" }`, which Oriel forwards to
`block.event` ([viewers.md](viewers.md)); a blur also forgets the pressed keys, whose releases won't come.

**Sizes and claiming** (`sizes.ts`). The terminal always has the block's size. When the pane's fitted size
changes, or a snapshot or `resize` arrives, the page asks for the pane's size with `resize` and no claim, once
per size; Rex applies it while Oriel owns the block or no client does. Before a key, a paste or composed text,
if the fitted size still differs from the block's, the page first sends `resize` with `claim: true`, once per
pair of sizes. Looking never claims. A fresh snapshot makes both to be asked again.

**Reconnecting** (`closes.ts`). 1000 is the page's own close. 1001, 4001 and a drop reconnect after 1, 2, 4, then
10 s at most, counted from the last snapshot, with the key read again. 4000 says "This block closed." and stops;
1008, 1009 and 4002 say why and stop.

**Leaving.** While the terminal is connected or trying to be, closing or reloading the tab asks first (the
browser's `beforeunload` prompt).

## Not built

- The mouse: Rex's document and `/api/help` don't describe the `mouse` and `wheel` payloads of `block.event`.
  The wheel scrolls xterm.js's own scrollback; a program that turns on mouse reporting gets nothing
  (`corpus/todos/mouse-and-wheel.md`).
- What Rex's programs print that xterm.js drops (Kitty graphics, OSC 133) is still unchecked
  ([open-questions.md](open-questions.md)).

## Tests

`npm run check` covers the key mapping (letters, shifted digits, arrows, F keys, the numpad, a Ctrl chord with
empty text, AltGr, the sides, a release, an unknown code), the bridge (copy with and without a selection, paste,
a composition and a dead key, a release only after a sent press), the input glue (claiming once before the
first key when the sizes differ and not when they match, paste from the paste event, focus), the size rules,
the close policy, the connection against a fake socket (messages, backoff, stop), the theme mapping, the
bounded counts (`ESC[2147483647S` finishes at once), the session list, the form's idempotency key, opening, the
polling, and the three routes against the fake Rex. `npm run test:rex` runs the routes against the real Rex in
an `oriel-test-` session.

`corpus/verify/08-terminal/browser-check.mjs` runs the page in Chromium against the real Rex: it builds and starts
Oriel on `127.0.0.1` with a temporary secret, signs in with a link code, makes an `oriel-test-` session from the
page, types `echo hello`, interrupts `sleep 30` with Ctrl+C, copies with Ctrl+C and pastes with Ctrl+V, resizes
the window and reads `stty size`, reloads (the tab asks first) and sees the same screen, opens the block from a
second page with WebGL and types from it, destroys the session and sees "This block closed.", and checks Rex's
session list is unchanged. It reads the screen from the DOM renderer, so its first browser has WebGL turned off.
All 14 checks passed on 2026-12-09 in a Linux container with Rex 1.0.1. See the README beside it.
