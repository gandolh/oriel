# 08 — Terminal: a session list and one live block in the browser

## Context

Brief 07 gave the server a WebSocket per viewed block (`corpus/wiki/viewers.md`): a shared snapshot, then every
output byte, and typing, keys, paste and sizes forwarded to Rex. Nothing in the page uses it yet. The owner's
grill on 2026-12-09 (`corpus/wiki/status.md`, "Settled for the coming briefs", and the newest entry in
`corpus/wiki/decisions.md`) put the terminal before the page shell. This brief makes Oriel usable: a plain list of
Rex's sessions, a way to make one, and the chosen session's focused block live in xterm.js, with keys, paste,
copy and reconnecting. The page shell (Rex for Mac's look, the sidebar, tabs, the manifest) is brief 09; split
panes are 10; Oriel's own Ctrl+B keys are 11.

Rex's side: `corpus/wiki/rex-api.md` and Rex's document (`curl --unix-socket "$XDG_RUNTIME_DIR/rex/server.sock"
http://localhost/llms.txt`): `session.create`, `session.attach`, a window's `focused_block_id` and the session's
`active_window_id`, `client.key` (the key object's fields and its list of key names), `block.event` (`paste`,
`focus`).

### Calls made for this brief (2026-12-09)

The owner's (grill): terminal first; the page claims a block when the owner types into it, never for opening or
looking; copy and paste follow Windows Terminal; Oriel lives in a browser tab, so the browser keeps Ctrl+W,
Ctrl+T and Ctrl+N and the page asks before a tab with live terminals closes.

The controller's (technical, by convention or the code):

- **Sessions API.** `GET /api/sessions` lists them; `POST /api/sessions` makes one (an optional label, one
  window with a shell, and an `idempotency_key` the page makes per click, so a retried request makes one
  session); `POST /api/sessions/:sessionId/attach` attaches and answers the active window's focused block.
  Attaching changes Rex's state, and no GET in Oriel does (`access.md`). The page polls the list every 5 s
  while visible, as the health line does; following Rex live (events) is the shell's, brief 09.
- **Which block.** The active window's focused block at the moment the session is opened. A focus change made
  later by another client doesn't move the page (brief 09 follows it).
- **Keys never go through xterm.js** (`decisions.md`, "xterm.js in the browser"). The page catches `keydown`
  and `keyup` before xterm.js does and sends `key` messages: `key` is `KeyboardEvent.code` in Rex's snake case
  (`KeyA` → `key_a`, `Digit1` → `digit_1`, `ArrowUp` → `arrow_up`, `F5` → `f5`, `NumpadEnter` → `numpad_enter`),
  `unidentified` for a code not in Rex's list; `mods` from the event in Rex's order (with `_side` names for a
  right-hand modifier, tracked from its own key events); `text` the printable character the key typed, empty
  for a Ctrl or Alt chord (AltGr typing counts as text, with `ctrl+alt` in `consumed_mods`); `consumed_mods`
  `shift` when Shift changed the text; `unshifted_codepoint` from `navigator.keyboard.getLayoutMap()` where it
  exists (Chrome, Edge), else derived from the code for letters and digits, else 0; `composing` for a dead key or
  an input method; `action` `press`, `repeat` (`event.repeat`) or `release` (sent only for a key whose press was
  sent). A finished input-method composition goes as `input`. xterm.js's own `onData` (its key bytes and its
  answers to queries) is never sent.
- **Copy and paste without a clipboard-read prompt.** Ctrl+C with a selection copies it
  (`navigator.clipboard.writeText`) and clears it; without one it is a key. Ctrl+Shift+C copies. Ctrl+V and
  Ctrl+Shift+V are not sent as keys: the browser then fires its own `paste` event, which the page takes (as it
  takes right-click Paste) and sends as `paste`.
- **Claim on typing.** The page sizes its terminal to the block's size. On a key press, if the size that fits
  the pane differs from the block's, the page first sends `resize` with that size and `claim: true`. When the
  pane changes size, it sends `resize` without a claim (it applies while Oriel owns the block or no one does).
  A block made by `session.create` starts with no owner, so its size follows the pane at once.
- **Focus.** A new `focus { action: "in" | "out" }` message forwards the terminal's focus to `block.event`
  (programs that turn on focus reporting see it).
- **Mouse.** Not in this brief: Rex's document and `/api/help` don't describe the `mouse` and `wheel` payloads.
  The wheel scrolls xterm.js's own scrollback. A todo holds the rest.
- **Counts in the browser.** xterm.js 6 trusts CSI counts as the server's mirror did. The page's terminal gets
  the same bounds as `server/src/domain/mirror/bounded-counts.ts`, through xterm.js's public
  `parser.registerCsiHandler`; an oversized repeat is dropped.
- **Ends and reconnecting.** 1000 is the page's own close. 1001, 4001 and a drop (1006) reconnect after 1, 2, 4,
  then 10 s at most, and a fresh snapshot replaces the screen. 4000 shows that the block closed and stops. 1008,
  1009 and 4002 show their reason and stop. The `state`, `exited` and `error` messages show in a line above the
  terminal.
- **Colours.** Rex's theme for the block (`snapshot.theme`, `theme`) is applied to xterm.js when it comes; until
  then the page's light or dark tokens. The theme picker is brief 13.

## Files you OWN

- `shared/src/sessions.ts` (new), `shared/src/viewer.ts` (the `focus` message), `shared/src/index.ts`, tests
- `server/src/features/sessions/` (new): the routes, tests, `live.rex.test.ts`
- `server/src/features/viewers/input-queue.ts` (`focus` → `block.event`), its tests
- `server/src/app.ts`, `server/src/server.ts` (pass the session model), `server/src/testing/`
- `web/src/features/sessions/` (new), `web/src/features/terminal/` (new), `web/src/App.tsx`, `web/src/lib/api.ts`,
  `web/src/styles/index.css` (tokens the terminal needs), `web/src/lib/cn.ts` (their names)
- `web/package.json` (`@xterm/xterm` 6.0.0, the WebGL and fit addons that match it, exact pins), the lockfile
- `corpus/verify/08-terminal/` (new): a browser check against the real Rex
- `corpus/wiki/terminal.md` (new), `corpus/wiki/viewers.md`, `corpus/wiki/architecture.md`,
  `corpus/wiki/open-questions.md`, a new todo for the mouse, `corpus/todos/viewers-notes-from-the-review.md`

## Files you must NOT touch

- `server/src/domain/` (the client, the streams and the mirror), `server/src/plugins/access.ts`
- `design/`, `vendor/`, `web/vendor/`
- Any Rex session you didn't create (root CLAUDE.md, the Rex rule): tests and checks label theirs `oriel-test-`

## What to do

1. **Contract.** `shared/src/sessions.ts`: the list answer (`{ sessions: [{ id, label }] }`), the create body
   (`{ label?, idempotencyKey }`, label at most 128 characters) and answer (`{ id, blockId }`), and the attach
   answer (`{ id, label, blockId | null }`). Add `focus { action }` to the viewer's client messages.
2. **Routes (`server/src/features/sessions/`).** As above, through the `SessionModel` and the `RexClient`,
   behind the gate like every `/api` route. Create calls `session.create` with one window holding a
   `com.superlogical.terminal.shell` block and the idempotency key; attach calls `SessionModel.attach` and
   reads the view. Rex's errors become `ApiError`s (`session_not_found` → 404; Rex not connected → 503).
3. **Focus.** `input-queue.ts` sends `focus` as `block.event` `{ type: "focus", payload: { action } }`.
4. **The session list (`web/src/features/sessions/`).** The sessions by label, the open one marked; a small form
   to make one (an optional label); opening one attaches it and shows its block. Empty, loading and error
   states say what to do. Base UI wrappers only (`.claude/rules/web.md`).
5. **The terminal (`web/src/features/terminal/`).** xterm.js 6 with the WebGL renderer (the DOM renderer when
   WebGL fails or its context is lost), 5,000 lines of scrollback, the fit addon to measure the pane (1 to 1000
   each way), the counts bounded (above). The viewer socket: `oriel.view.v1` plus `oriel.key.<key>` from the
   stored key; a snapshot resets the terminal, sizes it and writes `data`; binary frames are written in order;
   `resize` resizes. Keys, copy, paste, focus, claiming and reconnecting as above. Keep the logic that needs no
   DOM (the key mapping, the close-code policy, the claim rule) in plain modules with their own tests.
6. **The page (`App.tsx`).** The list beside the terminal, the health line kept small. While a terminal is live,
   `beforeunload` asks before the tab closes.
7. **Browser check (`corpus/verify/08-terminal/`).** A script with Playwright (installed in a scratch folder, as
   brief 01's scripts did) that builds and starts Oriel on `127.0.0.1` with a temporary secret, signs in with a
   link code, makes an `oriel-test-<random>` session from the page, waits for the prompt, types `echo hello` and
   Enter and sees `hello`, interrupts `sleep 30` with Ctrl+C, copies a selection with Ctrl+C and pastes it with
   Ctrl+V, resizes the window and sees the block's size follow after a key, reloads and sees the same screen,
   destroys the session and sees the page say the block closed. Rex's session list is the same before and after.
8. **Wiki.** `terminal.md`: the page's terminal, the key mapping, copy and paste, claiming, reconnecting, what
   the browser keeps. Update `viewers.md` (the `focus` message), `architecture.md` (the features, xterm.js),
   `open-questions.md`. A todo for the mouse and the wheel. Close the CSI-bound item in the viewers todo.

## Acceptance

- `npm run check` passes (only the `::1` tests may fail in a container without IPv6), with tests for: the new
  schemas; the three routes with the fake Rex (the list, a create that repeats its key making one session, an
  attach answering the active window's focused block, 404 and 503); `focus` reaching `block.event`; the key
  mapping (letters, shifted digits, arrows, F keys, the numpad, Ctrl+C with empty text, AltGr, a dead key, a
  release only after a sent press, an unknown code); copy with and without a selection; paste from the paste
  event; claiming once before the first key when the sizes differ and not when they match; the close-code
  policy; the page's terminal finishing `ESC[2147483647S` at once.
- `npm run test:rex` passes, with the sessions routes against the real Rex in an `oriel-test-` session, and leaves
  the session list as it was.
- The browser check passes in this container.
- The owner's checks, on their machine, recorded in the outcome note when done: which Ctrl keys reach the
  terminal in a Chrome or Edge tab, and whether Firefox opens `oriel.localhost` and runs the terminal.
- `bash corpus/lint.sh` passes.

## Outcome

Built 2026-12-09 (commits eb05db7 and 13e0edf, then the corpus commit). See [terminal.md](../../wiki/terminal.md).

- Contract in `shared/src/sessions.ts` and the `focus` message in `shared/src/viewer.ts`; the routes in
  `server/src/features/sessions/`; `focus` in `input-queue.ts`; the page's `features/sessions/` and
  `features/terminal/`, with `Button` and `TextField` wrappers in `components/ui/`. `ApiError` gained `conflict`
  (409) and `unavailable` (503). Tests get the idle session model and streams from `idleRexParts()` in
  `buildTestApp.ts`, which replaced `idleStreams()`.
- Not as written: the counts are bounded through xterm.js's core parser hook, not the public
  `parser.registerCsiHandler`, which hands a handler a copy of the parameters (the server's mirror does the
  same). `composing` is always false: a composition or a dead key is left to xterm.js and its text sent as
  `input`, so Rex never sees half of one. The terminal is a lazily loaded chunk, so the sign-in page doesn't load
  xterm.js.
- Added: the viewers live test now sends `resize` with `claim: true` and sees Oriel become the block's owner.
- Found: with no Rex theme, the page's colours must come from an element with a background; a transparent one
  made xterm.js draw black under dark ink in the light theme. Seen in a screenshot, fixed before the commit.
- Built in the same Linux cloud container as brief 07, against Rex 1.0.1: `npm run test:rex` passed 9 of 9,
  the browser check 14 of 14 (WebGL in the second page), and `npm run check` passed but for the 9 tests that
  bind `::1`. In that check the block had no owner, so the window's size applied without a claim; the claim is
  covered by the unit tests and the live test above.
- The owner's checks (Ctrl keys in a Chrome or Edge tab, Firefox on `oriel.localhost`) wait for the owner's
  machine: [open-questions.md](../../wiki/open-questions.md). brief-board wasn't installed in the container.
