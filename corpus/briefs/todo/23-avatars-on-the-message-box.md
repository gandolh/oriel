# Task 23: Avatars on the message box

**Depends on:** [20](../done/20-session-status-reaches-the-page.md) (status on the page), [21](../done/21-avatar-art-three-pixel-characters-and-their-marks.md) (the art) and [22](../done/22-a-message-box-under-the-terminal.md) (the box they walk on).

**Builder:** Opus: animation, pointer handling over a live terminal, and a browser check.

**Before you start:** run `brief-board guide`.

## Context

The owner asked for small pixel avatars, one per Rex session, that walk along the top of the message box as if it were the ground. They show what the session's program is doing: thinking while it works, a mark when it's done or waiting. They can be dragged anywhere and fall back down, a few of them fly, and they meet and react to each other. Hovering over one shows which session it is, and clicking it opens that session.

## Where it lives (researched 2026-12-12)

| Layer | Drag anywhere | Hover | Click opens the session | Walks across panes | Verdict |
| --- | --- | --- | --- | --- | --- |
| A terminal program in a Rex pane, as leaf does | no, only inside its own pane | in its pane | through the `rex` CLI | no | Stuck in one block. In Oriel it needs Kitty images (brief 19 open) and the mouse (brief 15 unbuilt) |
| Rex's Lua (`init.lua`) | no | no | yes, as an action | no | Lua binds keys, defines actions and layouts, follows events (`rex.on`) and asks for input (`rex.ui.input`, `rex.ui.pick`); it can't draw on a client's window (its `rex` table read through `rex config check`) |
| Oriel's page | yes | yes | yes | yes | Chosen: the only layer that does all four, in Oriel's own TypeScript |
| A desktop pet outside the browser (as Claude Pet, Hopet and claudlet do) | yes | yes | not into Oriel | over every app | A native app with its own window, outside this repo; noted, not built |

What it costs: avatars show only the sessions of the Rex that Oriel talks to, the one in WSL. The Rex for Windows app has its own server and its sessions don't appear.

## Decisions

All settled. None is open.

- **One avatar per session** in the page's feed (brief 20), at most 12. Past 12, sessions that are blocked, in error, done and unseen, or working come first, then the most recently updated.
- **The ground:** a strip 48 px high between the terminal and the message box (owner, 2026-12-12). Its floor is the box's top edge, and nothing rests over the terminal or inside the box. With the box hidden, the strip sits at the bottom of the page, and the page's bottom edge is the floor. Flyers stay in the strip's upper half and land now and then. The page shell brief keeps this strip.
- **Character and tint come from the session's id** through a stable hash: three characters, four tints. A session keeps its avatar across reloads.
- **Rendering:** one element per avatar in a layer fixed over the page. The layer ignores the pointer, and only the avatars take it. Frames are painted once per character and tint from `sprites.generated.ts` (brief 21) and shown at 2x with `image-rendering: pixelated`. One `requestAnimationFrame` loop moves them with transforms, and it stops while the tab is hidden. No canvas hit testing and no physics library.
- **Moving:** walkers walk, hoppers hop and flyers flap, at 20 to 40 px a second, stopping and turning at random and at the strip's ends, and they push gently apart when they overlap.
- **Status:**
  - idle: wanders. After 10 minutes with no change it sits, eyes closed, with `z`.
  - working: walks slowly or stands, with the thought bubble's dots growing.
  - blocked: stops and faces the front. `!` for permission, `?` for a question, a key for a password, `!` when the kind is unknown. Until the state changes.
  - done and unseen: one hop, then a check that stays until the session is opened.
  - error and unseen: the landing frame held, with `×`, until the session is opened.
- **Meeting each other** (each pair waits 60 seconds before meeting again, and an avatar is in one meeting at a time): two wanderers that meet stop, face each other and show a heart. When one becomes done, the others within 160 px hop once. A flyer near an idle walker may land on its head for a few seconds.
- **The pointer:** a hover of 300 ms shows a tooltip with the session's label, the focused terminal's title, and the state with its message ("working · Running tests"), as plain text, shortened. A press and release that moves under 4 px is a click: it opens the session (`useOpenSession`), which marks it seen. A longer move is a drag: the avatar follows the pointer in its held frames anywhere on the page, above everything. On release, walkers and hoppers fall back to the floor and land, and flyers fly back. Avatars never take keyboard focus, so typing goes on where it was.
- **Familiar UI:** the layer is `aria-hidden`, and the session list stays the way to find and open sessions. A switch beside the page's theme switch, never on the strip it hides, turns the avatars and the strip off (stored in `localStorage`) and gives the terminal its rows back.
- **Reduced motion** (`prefers-reduced-motion: reduce`): avatars stand at evenly spread spots, the marks show without moving, nobody hops, and dragging still works.
- **Budget:** under 1 ms a frame for 12 avatars, measured in the browser check.

## Files you OWN

- `web/src/features/avatars/` (new; `sprites.generated.ts` stays brief 21's, written only by `pack.mjs`)
- `web/src/App.tsx` and the layout styles (the strip's slot from brief 22)
- `corpus/wiki/avatars.md` (new; it carries the table above), `corpus/wiki/glossary.md` (avatar, ground strip), `corpus/wiki/status.md`, `corpus/log.md`, `corpus/index.md`

## Files you must NOT touch

- `server/`, `shared/`, `web/src/features/compose/` beyond reading the box's position, and the terminal's key handling
- Any Rex session not labelled `oriel-test-`

## Acceptance

- Unit tests with a fake clock: each state's behaviour and mark; `unseen` cleared by opening; the hash gives the same character and tint every time; 4 px tells a click from a drag; meeting cooldowns; the order past 12 avatars; reduced motion.
- A browser check in Chromium, as brief 08's runs, against the real Rex with three `oriel-test-` sessions: three avatars on the box's top edge; the tooltip shows a session's label and title; a click opens that session; a drag and release lands back on the floor; typing in the terminal still reaches the shell after a click and after a drag; `printf` of `working`, `blocked` with `kind=permission`, then `done` in one session shows the bubble, `!`, then the check, and opening the session clears it; the switch hides the strip and the terminal grows; under 1 ms a frame. Screenshots stay in a scratch folder outside the repo and are deleted afterwards.
- `npm run check` passes.

## Owner steps

- `npm run service:update`, then watch the avatars of a few Claude Code sessions.
