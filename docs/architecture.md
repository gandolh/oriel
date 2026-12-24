# Architecture

Oriel is a Node server beside Rex and a React page the browser loads from it. The server is the only part that talks to Rex. It does so over Rex's unix socket, which admits any process running as the same user.

```mermaid
flowchart LR
  rex["Rex server<br/>(unix socket)"]
  subgraph oriel["Oriel server"]
    control["Control client"]
    copies["Terminal copies<br/>(libghostty in WebAssembly)"]
    status["Session statuses"]
  end
  subgraph page["Page in the browser"]
    list["Session list<br/>and characters"]
    term["Terminal<br/>(xterm.js)"]
    box["Message box"]
  end
  rex <--> control
  rex -- "bytes of each block" --> copies
  control --> status
  status -- "/api/events" --> list
  copies -- "snapshot, then bytes" --> term
  term -- "keys, mouse, paste" --> control
  box -- "text in one go" --> control
```

## The main flow: opening a session

1. `npm run link` prints a one-time link. The page trades its code for a cookie and a key, and every later request needs both.
2. The page opens `/api/events` and gets the session list, then each change of status.
3. You pick a session. The page opens a WebSocket for the terminal block that has the focus in Rex.
4. The server sends a snapshot of that block from its own copy, then every byte Rex sends after it.
5. What you type goes back through one queue per block, so two tabs can't interleave halves of a paste.
6. If the connection to Rex or to the page drops, the server resumes the stream or starts it over with a fresh snapshot.

## What keeps it local

The server listens on `127.0.0.1` and `::1` only, answers to the name `oriel.localhost`, and refuses requests with another Host or Origin. The checks and their order are in [the access page](../corpus/wiki/access.md).

## Where to read more

- [corpus/wiki/architecture.md](../corpus/wiki/architecture.md): the workspaces, the ports and the settings
- [corpus/wiki/streams-and-mirror.md](../corpus/wiki/streams-and-mirror.md): the terminal copies
- [corpus/wiki/viewers.md](../corpus/wiki/viewers.md): the WebSocket a page views a block through
- [corpus/wiki/session-status.md](../corpus/wiki/session-status.md): how a status gets from a program to the page
- [corpus/wiki/terminal.md](../corpus/wiki/terminal.md): keys, the mouse, copy and paste
