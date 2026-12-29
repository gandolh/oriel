---
summary: Research of 2026-12-29 behind tasks 40 to 45 - what the Rex app for Windows shows as the owner uses it (a top bar with the session over its host, the session's windows as tabs with a "+", a header with split and close on each pane, no sidebar), how the owner's Rex setup ties a session to a folder though Rex keeps none, what Oriel's page has of all that today (a sidebar, one terminal, no tabs, no splits, no folder), which Rex calls each missing piece needs and what Oriel's server already holds, and whether the session-panel mod's pane draws right inside Oriel (its glyphs are one cell wide but missing from Consolas, the mouse reaches it by cell and not by pixel, picture tiles swapped often were never tried). Read before changing the page's layout, adding a Rex call or touching the mouse and picture paths.
updated: 2026-12-29
---

# Oriel beside the Rex app for Windows, researched 2026-12-29

**We learned** that Oriel shows one terminal per session and can change nothing but that, while its server already
holds every session's windows and layers. **You should** send those to the page and add the calls first, which nobody
needs to see, and have the new layout drawn before any of it is built.

The owner asked on 2026-12-29 for "the oriel web app to be similar to the rex win app", with a picture of that app:
"on the sessions i can choose between my root directories. claude sessions are tabs and each session has it's own
tabs. Claude mod is like a sidebar that comes from claude, but make sure it renders correctly." This revisits the
decision of 2026-12-06 that the page follows Rex for Mac's layout ([decisions.md](decisions.md)).

Each claim is marked **[R]** read in code or docs, **[M]** measured, or **guess**. The picture is not in the
repository: a capture of the owner's screen stays out of git.

## What the app shows

| Part | What it is in Rex |
|---|---|
| A top bar: logo, three small icons, then the session's label over the host's name | the session and the server it lives on **[R]**; what the three icons do: **guess** (a menu, the activity view, the palette) |
| Tabs in the same bar, each with an icon, a title and a "…", the chosen one with a ✕ | the session's windows. A window without a label shows its terminal's title **[R]**. The icon as "the program in it" is a **guess** |
| "+" after the tabs | a new window |
| A header on the pane: title, then split right, split down, two dim buttons and ✕ | the block. The dim ones are a **guess**: float and zoom |
| No sidebar | sessions are picked from the bar |
| A panel at the right inside the pane | not Rex at all: Claude Code draws it in the same block. It is the session-panel mod |

## A session stands for a folder

Rex keeps no folder on a session: a session is an id and a label **[R, Rex's protocol reference]**. The owner's own
Rex config adds the rule. It makes one session per folder, names it after the folder's last part, and starts every new
tab and split in that folder, which it finds again from the label and a short list of folders. A picker lists recent
and favourite folders. So "choosing between my root directories" is choosing a session.

Oriel can't lean on that config. It answers a picker request from Rex with `not_supported`
(`server/src/domain/rex/client.ts`), so the config's picker never shows in Oriel **[R]**. And the config is one
person's file. Oriel needs the rule itself: a list of folders of its own, and a session that belongs to the folder
whose last part is its label.

## What Oriel has today

| Part | Oriel | Where |
|---|---|---|
| Sessions | a sidebar with labels and a form for a new one | `web/src/App.tsx`, `web/src/features/sessions/` |
| A new session | a label and nothing else, no folder | `shared/src/sessions.ts`, `server/src/features/sessions/routes.ts` |
| What is shown | one terminal: the active window's focused block, picked by the server | `web/src/features/sessions/useOpenSession.ts` |
| Tabs, "+", close, rename | none | |
| Splits, a pane's buttons | none. A line over the terminal has the label and the status | `web/src/features/terminal/Terminal.tsx` |
| The host's name | none | |
| Its own parts | the message box, the avatars' strip, three switches in the header | |

The server knows more than the page. It keeps every session's windows and layers and follows their events
(`server/src/domain/rex/types.ts`, `sessions.ts`), and sends the page session statuses only
(`shared/src/events.ts`) **[R]**.

## What each missing piece needs

| Piece | Rex call | In Oriel's server | On the page |
|---|---|---|---|
| The tabs of a session | the list of a session's windows, and the window events | sent in the feed since task 40 | nothing |
| A new tab in the session's folder | a new window whose shell gets a `cwd` | done by tasks 41 and 42 | functions, no control |
| Close, rename, choose a tab | close, rename and focus of a window | routes since task 41 | functions, no control |
| Split right and down, close a pane, choose a pane | split, close and focus of a block | routes since task 41 | functions, no control |
| A session in a folder | a new session whose first shell gets a `cwd` | a list of folders and a route since task 42 | functions, a form without a folder |
| Panes side by side | one viewer per block | one viewer, for one block | one terminal |

Two things the builder of the calls had to find out, because the reference doesn't say:

- whether choosing a window is shared between the clients of a session. Task 41 found that it is: the chosen tab and
  the focused pane are the session's, not a client's. So Oriel's two choose routes make no Rex call, and the page
  keeps its own choice ([access.md](access.md), "The routes for tabs and panes");
- what a second viewer costs. Each block has a mirror of its own in the server
  ([streams-and-mirror.md](streams-and-mirror.md)).

## The mod's pane inside Oriel

The program runs in Rex and not in Oriel, so it sends the same bytes whichever app shows the block
([rex-api.md](rex-api.md)). What may differ is how Oriel draws them. No run of the pane in Oriel is recorded anywhere.

| What the pane uses | Oriel | Risk |
|---|---|---|
| Glyphs such as ✿ ✎ ✓ ✗ ✕ ● ○ ▸ ▾ | each is one cell wide by Unicode 11 **[M]**. The page loads no font of its own: `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace` | Consolas lacks ✿ ✎ ✓ ✗ ✕ **[M]**, so the browser takes them from another font. The cell keeps its place, but the glyph may sit off centre or look cut |
| Meters | cells with a background colour, in true colour | none seen |
| The mouse | by cell: press, drag, motion, wheel ([terminal.md](terminal.md)). Not by pixel: the page sends whole cells and the server leaves out the `pixel` field that Rex takes | a note from a test in Rex says the pane's scene gets the mouse in pixels while it is drawn. What a program that asked for pixels gets from Oriel is not known |
| Pictures | the scene is tiles of 6 by 3 cells, swapped several times a second. Oriel draws pictures on a layer over the text, placeholders too ([terminal.md](terminal.md)) | many small tiles swapped often were never tried. An animation inside one picture shows its first frame only, which the tiles don't use |
| The fallback | half-block characters when pictures are refused | none seen |

The running service may be older than the repository. A check of the pane only counts on a build that has the mouse
and the picture layer.

## Verdicts

| Idea | Verdict | Where it lands |
|---|---|---|
| Send the page each session's windows and layers | adopt | task 40. Nothing to see |
| The calls for tabs and panes | adopt | task 41. Nothing to see |
| A list of folders, and a session per folder | adopt | task 42. Oriel's own list, one path a line |
| Read the owner's Rex config for the folders | no | it is Lua, it is one person's, and Oriel is public |
| A top bar with the session, its tabs and "+", and no sidebar | adopt, drawn first | task 43 |
| Panes side by side with a header each | adopt, drawn first | task 44 |
| Check the mod's pane and repair what is off | adopt | task 45 |
| The three small icons of the app's bar | wait | nobody here knows what they do. Asked with the drawing |
| Rex's own keys (Ctrl+W, Ctrl+T) | no | a browser tab never gets them. Oriel's keys stay behind Ctrl+B ([decisions.md](decisions.md)) |
| The app's window buttons | no | the browser has them |

## What stays as it is

The message box, the avatars and their strip, the sign-in, the three switches (they may move into a menu, which the
drawing shows), and the rule that Oriel's keys sit behind Ctrl+B.

## How it was read

- Oriel at `e1e93ab`: the page's parts, the shared types, the server's routes and its Rex client, and the wiki pages
  linked above.
- Rex 1.0.1's protocol reference, `rex --help`, and read-only listings of a running server. No session, tab or pane
  was made or changed.
- The owner's Rex config, read on the owner's machine. Nothing of it is copied here.
- The session-panel mod at version 1.19.1, in the skills library.
- Widths were asked from the installed Unicode 11 table in Node, and the fonts with `fc-query`.
- Not found: what the app's three icons do; the mode numbers and the picture protocol Claude Code uses in Rex; what
  Rex sends a program that asked for pixels when a client gives cells.
