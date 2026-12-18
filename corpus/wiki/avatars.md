---
summary: The avatars on the message box, built by brief 23 on 2026-12-18. One small pixel character per Rex session (at most 12) walks on a 48 px strip between the terminal and the message box; its character and tint come from a hash of the session's id, its mood and mark from the session's status. They wander, meet, ride and hop; a click opens the session, a drag carries the avatar anywhere and it falls back; reduced motion pins them to spots; a switch hides them. Where it lives (the four layers weighed), the strip and the layer, moods and marks, moving, the pointer, the deviations from the brief, the checks, the frame budget and the JS it cost.
updated: 2026-12-18
---

# Avatars

Code: `web/src/features/avatars/` (the world, the meetings, the poses, the sheets, the layer, the strip and the switch),
wired in `web/src/App.tsx`. The art is brief 21's `web/src/features/avatars/sprites.generated.ts`, written only by its
`pack.mjs`; the status comes from the page's feed ([session-status.md](session-status.md)); the strip sits on the message
box ([message-box.md](message-box.md)).

## Where it lives (researched 2026-12-12)

| Layer | Drag anywhere | Hover | Click opens the session | Walks across panes | Verdict |
| --- | --- | --- | --- | --- | --- |
| A terminal program in a Rex pane, as leaf does | no, only inside its own pane | in its pane | through the `rex` CLI | no | Stuck in one block. In Oriel it needs Kitty images (brief 19 open) and the mouse (brief 15 unbuilt) |
| Rex's Lua (`init.lua`) | no | no | yes, as an action | no | Lua binds keys, defines actions and layouts, follows events (`rex.on`) and asks for input (`rex.ui.input`, `rex.ui.pick`); it can't draw on a client's window (its `rex` table read through `rex config check`) |
| Oriel's page | yes | yes | yes | yes | Chosen: the only layer that does all four, in Oriel's own TypeScript |
| A desktop pet outside the browser (as Claude Pet, Hopet and claudlet do) | yes | yes | not into Oriel | over every app | A native app with its own window, outside this repo; noted, not built |

What it costs: avatars show only the sessions of the Rex that Oriel talks to, the one in WSL. The Rex for Windows app
has its own server and its sessions don't appear. (The table's notes on briefs 15 and 19 are as of 2026-12-12; 15 has
since been built.)

## The strip and the layer

**The strip** (`AvatarGround`) is a 48 px row in `main`'s column between the terminal and the message box; its bottom
edge, the box's top, is the floor. With the box hidden or no session open, it is the column's last row and cancels
`main`'s bottom padding, so the page's bottom edge is the floor. It shows under the placeholder too, when no session is
open. With the avatars off, the strip goes and brief 22's 8 px gap comes back above the box.

**The layer** (`AvatarLayer`) is fixed over the whole page: `pointer-events-none`, `aria-hidden`, `z-50`, and only the
avatars take the pointer. Each avatar is one element 48 x 44 px (its 24 px frames at 2x, down to sprite row 21, where
every character's feet are) with two children: the body, a background position on its sheet, mirrored with `scaleX(-1)`
when it faces left (the art faces right), and the mark, 24 px beside its head. It carries `data-avatar`,
`data-character`, `data-frame`, `data-mark`, `data-facing` and, while dragged, `data-held`.

**The sheets** are painted once per character and tint on a canvas from the generated grids, the body's ramp swapped for
the tint, and kept as PNG data URLs (the page's CSP allows `img-src 'self' data:`), shown with
`image-rendering: pixelated`. The marks have one sheet of their own.

**One `requestAnimationFrame` loop** reads the strip's box, steps the world (`world.ts`) and the meetings (`social.ts`),
and writes each avatar's transform and data attributes; React renders only when the avatars or the hovered one change. The loop
stops while the tab is hidden (`visibilitychange`) and starts again when it shows; a step is never longer than 100 ms.

## Who gets one

- **One per session in the feed, at most 12** (`choose.ts`). Past 12, the most urgent come first: blocked, error, done
  and unseen, working, then the rest, each by the latest `updatedAt`. The chosen keep the feed's order.
- **Character and tint from the id** (`identity.ts`): FNV-1a over the id; the character is the hash mod 3 (walker,
  hopper, flyer), the tint the hash divided by 3, mod 4 (amber, blue, green, terracotta). A session keeps its avatar
  across reloads, and a test pins two ids to theirs.

## Moods and marks

`moodOf` in `mood.ts` turns a status into a mood; `pose.ts` gives the frame and the mark.

| Status | Mood | What it does | Mark |
| --- | --- | --- | --- |
| blocked | blocked | stops where it is, on the floor, facing right, until the state changes | `!` (permission, or no kind), `?` (question), a key (password) |
| error and unseen | error | the landing frame held where it is | `×` |
| done and unseen | done | one hop, then wanders | the check, until the session is opened |
| working | work | walks slowly (8 to 14 px a second) or stands | the thought bubble's dots, growing every 450 ms |
| idle, or done or error seen | wander | wanders | none |
| idle, 10 minutes with no change | sleep | sits with its eyes closed, where it is | `z`, then `zz`, every 800 ms |

The 10 minutes count from the last change the page saw to the session's state, kind, message, unseen flag or
`updatedAt`, so a reload starts them again. Opening the session (a click on the list or on the avatar) says seen, and the check or
`×` goes when the feed brings the change.

## Moving

- **Wandering:** walks at 20 to 40 px a second for 1.5 to 5 s, or pauses 1 to 4 s, turning at random and at the strip's
  ends. Walkers step every 140 ms, hoppers stride with an 8 px lift, flyers flap every 100 ms with their feet 10 to
  22 px above the floor and land on about a third of their pauses.
- **Space:** two avatars closer than 34 px push apart at 30 px a second.
- **Meetings** (`social.ts`): two wanderers on the floor within 36 px stop, face each other and show a heart for 2.5 s.
  A pair waits 60 s before meeting again, and an avatar is in one meeting at a time.
- **Rides:** a wandering flyer in the air within 40 px of a wandering walker lands on its head half the time, for 4 s,
  and is carried until the time is up or the walker stops wandering. A ride counts as the pair's meeting.
- **Cheering:** when one becomes done, every other avatar within 160 px hops once (14 px, 450 ms).

## The pointer

- **Hover:** after 300 ms a tooltip shows the session's label, its focused terminal's title, and the state with its
  message ("working · Running tests", or "done · unseen"), as text, each line cut at 48 characters with "…".
- **Focus stays put:** `mousedown` and `pointerdown` on an avatar are `preventDefault`ed, so typing goes on wherever it
  was; avatars are never focusable.
- **Click:** a press and release that moves under 4 px opens the session with `useOpenSession` (attach, then seen). A
  click on the open session's own avatar does nothing.
- **Drag:** a longer move picks the avatar up in its held frames, under the pointer, anywhere on the page and above
  everything. On release walkers and hoppers fall (1,800 px/s²) and land (250 ms in the landing frame), drifting back
  over the strip; flyers fly back to their height; one dropped past the strip's end walks back at 80 px a second, and
  one dropped below the floor rises back onto it.

## The switch and reduced motion

An **Avatars** switch beside the message box's switch in the header turns the avatars and the strip off and gives the
terminal its rows back; it is kept in `localStorage` under `oriel.avatars` (`shown` or `hidden`). The agent policy
refuses it, as it refuses every setting ([ui-sdk-trial.md](ui-sdk-trial.md)).

Under `prefers-reduced-motion: reduce` (followed live) avatars stand on even spots across the strip in the feed's order,
facing right, with no hops, meetings, rides or pushing; the marks hold one frame (the third dot, the single `z`).
Dragging still works, and a released avatar goes straight back to its spot.

## Deviations from the brief

- **Flyers cross the strip's top.** The art is 44 px tall, so a flyer cruising 10 to 22 px up, or riding on a head,
  pokes over the terminal's bottom edge by up to 18 px. The layer is over the terminal, so it is drawn, never covered.
- **Blocked faces right, not the front:** brief 21's art has no front-facing frame, so a blocked avatar stands in its
  idle frame.
- **Marks sit beside the head,** not over it, so they stay inside the strip.
- **Done avatars wander** with their check, rather than standing, so the strip doesn't fill with still avatars.
- **The strip also shows with no session open,** under the placeholder, so the avatars are there to open one.
- **A click on the open session's avatar does nothing:** opening it again remounted the terminal and lost the keys typed
  next (found by the browser check).
- **The agent files changed,** outside the brief's list: `.claude/rules/web.md` asks for a policy line for a new control,
  so `web/src/agent/policy.ts`'s comment names the switch, and the agent tests list it and check it is refused.

## Checks

- **Unit tests** with a fake clock and a fixed roll (`testing.ts`): `identity`, `choose`, `mood`, `world` (14),
  `social` (8), `sheets`, `AvatarLayer` (6, with fake `requestAnimationFrame` and a mocked sheet) and `AvatarsSwitch`.
  They cover each state's behaviour and mark, unseen cleared by opening, the stable hash, 4 px between a click and a
  drag, meeting cooldowns, the order past 12, and reduced motion.
- **The browser check** (`corpus/verify/23-avatars/browser-check.mjs`) passed 14 of 14 twice in Chromium against the real
  Rex, with `oriel-test-` sessions it made and killed: three avatars on the floor; the tooltip with the label and a
  `printf`'d title; a click opens and typing reaches that shell (also after a click on the open session's avatar); a
  drag lands back and typing still reaches the shell; `working`, `blocked` with `kind=permission`, then `done` show the
  bubble, `!`, then the check, cleared by opening; the switch hides the strip and the terminal grows from 34 to 37 rows.
- **A dark, reduced-motion shot** with four sessions put them at even spots (centres 393, 643, 893 and 1143 px), still
  over 1.5 s, the tooltip readable over the dark terminal.
- `npm run check`: 72 files, 611 tests, all passing but the 13 that need `::1`, which the container lacks (as before).

## The frame budget

Twelve avatars, the time inside the layer's animation frame callback, measured in the page over 5 s (300 frames): median
0.3 ms, 95th percentile 0.5 ms, slowest 0.8 ms (1.7 ms in an earlier run). Under the brief's 1 ms.

## What it cost

JS under `web/dist/assets/`, each file `gzip -9`, from a clean `npm run build`: the main entry 161,871 bytes (+7,839 over
the agent bridge's 154,032) and the total 281,343 (+7,838 over 273,505). The sheets are painted in the page, so no image
file ships.

## Seams for the briefs after it

- **The page shell** keeps the strip: `AvatarGround` takes a ref and `last`, and `AvatarLayer` takes the sessions, the
  strip's element and `onOpen`.
- **Status shown elsewhere** (the sidebar, the tab's title) reads the same feed; `moodOf` and `blockedMark` are the
  avatars' own reading of it.
