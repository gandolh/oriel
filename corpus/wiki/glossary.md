---
summary: Oriel's vocabulary, settled 2026-12-06 from Rex's own protocol document. Session, window (a tab in the UI), block (a pane in the UI), layout and split, client, owner, the control and data connections, the stream and its snapshot, rex1 messages, redraw, viewer, the status words working / waiting / done, the message box, the avatars and the ground strip they walk on, each with the words they replace. UI text uses Rex.app's words; code uses the API's.
updated: 2026-12-18
---

# Glossary

The page uses Rex.app's words (session, tab, pane); the code uses Rex's API words (session, window,
block). Where they differ, the entry gives both.

**Session**:
A group of related work that Rex keeps running whether or not anything is looking at it. Shown
in the sidebar.
_Avoid_: workspace, project

**Window**:
A tab within a session; it holds a layout of blocks. The page calls it a tab, the code a window.
_Avoid_: tab (in code), view

**Block**:
One application in a window; today always a terminal. The page calls it a pane, the code a block.
_Avoid_: pane (in code), terminal (when the block is meant, not its screen)

**Layout**:
How a window divides its space between blocks with splits, side by side or one above the other.
Floating layers hold blocks above the layout.
_Avoid_: grid, arrangement

**Client**:
A program connected to the Rex server, such as Rex.app, the `rex` CLI or Oriel's server. Oriel's
browser tabs are not Rex clients; they are viewers of Oriel.
_Avoid_: connection (for the program)

**Owner**:
The client that has claimed a block; the block takes its size and colours from it.
_Avoid_: controller, leader

**Control connection**:
The one WebSocket at `/api/control` that carries every method call and event.
_Avoid_: API socket, main socket

**Data connection**:
A WebSocket at `/api/data` that carries one block's stream, opened with a single-use ticket.
_Avoid_: output socket, pty socket

**Stream**:
The bytes one block produces, in order. It starts with a snapshot, then a nonce-marked resize,
then the program's output with rex1 messages inside it.
_Avoid_: feed, pty data

**Snapshot**:
The binary state of a terminal (Ghostty's format, `GHOSTSNP`) at the start of a stream.
_Avoid_: dump, image

**rex1 message**:
A Rex message inside a stream, an APC (Application Program Command) escape sequence `ESC _ rex1;<nonce>;<json> ESC \` (resize, theme,
child exited).
_Avoid_: control sequence (too broad), event (events come on the control connection)

**Redraw**:
VT bytes (the escape sequences a VT100-style terminal understands) that recreate a terminal's screen and recent history on a fresh browser terminal, sent
when a viewer joins and after a resize.
_Avoid_: replay, refresh

**Viewer**:
One browser tab showing a block through Oriel.
_Avoid_: client (that is a Rex word), subscriber

**Working / waiting / done**:
A program's status as Rex reports it: busy, waiting on the person, or finished. Shown as dots on
sessions and tabs.
_Avoid_: idle, blocked, alert (for the status itself)

**Message box**:
The box under the terminal where a command or a message is written and then sent to the open session's focused
block in one go, as a paste and an Enter ([message-box.md](message-box.md)).
_Avoid_: prompt box, input bar, composer (in the page's text; the code's folder is `compose`)

**Avatar**:
A small pixel character on the page for one Rex session, its look fixed by the session's id and its pose and mark by the
session's status; a click opens the session ([avatars.md](avatars.md)).
_Avoid_: pet, sprite (the art it is drawn from), mascot

**Ground strip**:
The 48 px row between the terminal and the message box that the avatars walk on; its floor is the box's top edge, or the
page's bottom when the box is hidden.
_Avoid_: floor (only its bottom edge), dock, tray
