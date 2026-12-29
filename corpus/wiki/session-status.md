---
summary: How each Rex session's status, and since brief 40 (2026-12-29) its windows, reach the page, as built by brief 20 on 2026-12-18. The server attaches every session (read only), keeps each terminal block's OSC 7501 records and title from one read and then Rex's block events, and shows a session's most urgent record (blocked, error, working, done, idle). A session that leaves working or blocked shows done (or error) as unseen until a program works again or the page says seen (POST /api/sessions/:sessionId/seen). One WebSocket, GET /api/events (protocol oriel.events.v1, the key as a protocol entry), sends Rex's state and the whole list on open, then each changed session at most 4 times a second, the latest winning. A session carries its windows in Rex's order, each with its label, its focused terminal's title, whether it is the active one, its tree of splits and its focused block; the page keeps them and draws nothing from them yet. The page's session list comes from it (the 5 s poll is gone) and reconnects after 1, 2, 4, then 10 s, keeping the last list. The fields, limits, close codes, seen rules and tests.
updated: 2026-12-29
---

# Session status

Programs in Rex's terminals report what they are doing with OSC 7501 (Claude Code does), and Rex keeps those
reports per block ([rex-api.md](rex-api.md#program-status-and-titles-brief-20-2026-12-18)). Oriel's server keeps
them for every session and pushes each session's status to the page. The avatars show it ([avatars.md](avatars.md),
[briefs/done/23](../briefs/done/23-avatars-on-the-message-box.md)), and a planned status brief will too.

## The model (`server/src/domain/status/`)

- **Every session is attached.** The `SessionModel` attaches each session it lists, in the background and read
  only (no ownership, no size), so Rex sends every terminal's block events and its view names the terminals
  ([rex-client.md](rex-client.md)). A probe on 2026-12-18 found attaching from a second connection changes
  nothing for the first.
- **Each terminal block** (creator `com.superlogical.terminal`) is read once with `program_status` and `title`
  when the model first learns of it from a view or an event, then followed by `program_status_changed`,
  `program_status_removed` and `title_changed`. After a control reset every block is read again. The reads are
  state reads: events already covered by an answer are dropped. A read is retried with the backoff, except after a
  dropped connection or for a block or session that is gone (`not_found`, `session_not_found`), which drops the
  block. `block_closed` drops it too. The step 1 probe found that the reads don't wake an idle terminal.
- **The most urgent record wins**, in a block and across a session's blocks: blocked, error, working, done, idle;
  a tie goes to the later `updated_at`. An unknown state counts as idle. `kind` (`permission`, `question`,
  `auth`) is kept only for blocked, `progress` (0 to 100) only for working and blocked, and `app` is
  `effective_app`, else `app`.
- **Finished, not seen.** A session that leaves working or blocked for anything else (done, idle, error, or no
  record) shows done, or error when that is its state, with `unseen: true`, and keeps showing it after Rex removes
  the records, until a program reports working or blocked again or the page says seen. Its `app` and `msg` are
  the last ones known; `updatedAt` is the record's, or Oriel's clock when no record dates the finish. Two tabs
  agree because it lives on the server; a server restart forgets it.
- **`focusedTitle`** is the title of the active window's focused block.
- **Plain text.** Titles, apps and messages are a program's text: control characters become spaces, and they are
  cut to 120 (`focusedTitle`, app) and 200 (a window's title, message) characters, by code point. The page never
  renders them as HTML.

## What a session carries (`shared/src/events.ts`)

`id`, `label`, `focusedTitle`, `state` (`blocked`, `error`, `working`, `done`, `idle`), `kind` (or null), `msg`
(or null), `progress` (or null), `app` (or null), `unseen`, `updatedAt` (or null) and `reporting`: the ids of the
session's terminals that hold a status record now. The message box asks it about the block it writes to, since `app`
can come from another pane.

## A session's windows

Beside those fields a session in the feed carries `windows`, in Rex's order. The list is empty when the session has
none, and until Oriel has read the session's view from Rex, which it does as soon as it hears of the session.

| Field | What it holds |
| --- | --- |
| `id` | Rex's id of the window. |
| `label` | Rex's label, as it is. A window nobody named has a label too, `Window` and the last eight characters of its id (`Window 89abcdef`), so a page that wants the title there has to know that form. |
| `title` | The title of the focused block's terminal, plain text; empty when none is set. |
| `active` | Whether it is the window the session shows. |
| `focusedBlockId` | The block with the focus in that window, or null. |
| `layout` | `{ type: "block", blockId }`, or `{ type: "split", direction, ratio, before, after }` with a layout on each side; null when no block is in it. |

`direction` and `ratio` are Rex's: `horizontal` puts `before` on the left, `vertical` puts it above, and `ratio` is the
part of the space `before` gets. The layout is the window's tiled layer. A **floating layer is not in the feed, nor is
a zoomed block**: when a block that floats has the focus, `focusedBlockId` names it and the layout doesn't hold it.
A layout Oriel can't read goes out as null, with the rest of the window.

The status model (`session-windows.ts`) reads them from the view the `SessionModel` keeps, and says when a view came
again or a title changed. The hub puts them beside the status and sends both as one `session` message, so a change that
is told twice, as a status and as windows, goes out once. The answer of `POST /api/sessions/:sessionId/seen` has the
status alone.

**An older page** ignores the field, as it ignores a message of a type it doesn't know: the schemas drop what they
don't name.

## The events socket (`server/src/features/events/`)

`GET /api/events`, protocol `oriel.events.v1`, behind the access gate like the viewer socket: the cookie, the
Origin and the key as a protocol entry (`oriel.key.<key>`); Oriel echoes only `oriel.events.v1`. A plain GET past
the gate answers 404. Messages, server to page only:

| Message | When |
| --- | --- |
| `{ type: "rex", state }` | First on open, then when Rex's state changes (`connecting`, `ready`, `rex-down`, `incompatible`). |
| `{ type: "sessions", sessions }` | Second on open, then when a session comes, goes or moves. A pending session message is dropped, since the list carries it. |
| `{ type: "session", session }` | When one session's status, label or windows change (a window made, closed, renamed, moved or chosen, a split made, closed or resized, a pane chosen, a title changed): at most 4 a second per session, the latest winning. |

| Close | Code |
| --- | --- |
| The page is done with it | 1000 |
| Oriel shuts down (and any socket opened while it does) | 1001 |
| The page sent a message | 1008 |
| The socket fell 1 MiB behind | 4001 (the page opens it again and gets the whole list) |
| More than 64 event sockets | 4002 |

## Seen

`POST /api/sessions/:sessionId/seen` (no body) clears the session's finish and answers its status, 404 for a
session Rex doesn't have. Every socket hears the change. The page says seen:

- when it opens a session (after the attach succeeds);
- when the open session shows a finish while the page is visible and has focus;
- otherwise at the next `visibilitychange` or window `focus` that finds the page in front and the session still
  open and unseen.

One finish (the session's id and `updatedAt`) is said once; a failed call is tried at the next chance.

## The page (`web/src/features/sessions/`)

`useSessions` holds one `EventsConnection` and returns `loading`, `ok` with the list, or `down` with a message:
the socket stopped (1008, 4002), it dropped before any list came, or Rex is `rex-down` or `incompatible`. Any
other close opens it again after 1, 2, 4, then 10 s, the viewer socket's delays, the count starting over at the
next message, and the last list stays meanwhile. Each session in the list has its `windows`; nothing draws them yet. `useOpenSession(sessions)` makes the
seen calls. Making a session needs no extra read: Rex's `session_created` reaches the socket.

`GET /api/sessions` stays for scripts. The health check's own 10 s poll (`useHealth`) is separate and stays.

## Tests

- `status-model.test.ts` (fake Rex): the reads, the state order, unknown state, kind and progress, unseen from
  done, idle and no record, an error finish, the finish kept after removal, seen, a report replacing it, every
  removal reason (and an unknown one), `block_closed`, title and message limits, labels and the list.
- `session-windows.test.ts`: the order, the active window, a tree of three panes, a floating focus, an unknown
  direction, a layout that can't be read.
- `events.test.ts` (shared): the schema with no window, three, and one split in three; and a page from before the
  windows, its schema written out by hand, reading a session as it did.
- `sessions.test.ts`: every listed or created session attached, a failed attach tried again, a gone one given up.
- `hub.test.ts`: window changes close together as one, a change told twice sent once, the messages on open, Rex's state, the 4-a-second limit and each session's own pace, the list
  replacing a pending change, and closes 1008, 4001, 4002 and 1001.
- `routes.test.ts` (events): each change of a session's windows from the fake Rex through the socket; refused without the cookie, the key, the Origin or the protocol; the list and
  changes; seen (200, 404, 400); 1008 and 1001 through the real app.
- Page: `events-connection.test.ts` (the delays, the reset, the stops), `useSessions.test.tsx` (the list, a
  reconnect keeping the list, down, the windows kept, a newer server's fields and messages ignored),
  `useOpenSession.test.tsx` (seen on opening, on a finish in front, on focus after a finish behind).
- `corpus/verify/40-tabs-in-the-feed/`: ten changes made in a real Rex, each in the feed within a second.
- `live.rex.test.ts` (events, `npm run test:rex`): in an `oriel-test-` session a shell prints working with
  progress, blocked with `kind=permission` and a base64 message, then done, and the socket carries each, then the
  title, seen, and the session gone after it is destroyed.
