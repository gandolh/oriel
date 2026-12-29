---
title: What the tasks of 2026-12-29 left
created: 2026-12-29
status: open
---

Tasks 40 to 42 gave the server a session's tabs and panes, the calls that change them and a folder for a session.
Their builders noticed these and left them, because no task named them. Each is small. None is urgent.

- **Two browser checks call a bare `rex`.** `corpus/verify/23-avatars/browser-check.mjs:39` and
  `corpus/verify/15-mouse/browser-check.mjs:34` start `rex` from the PATH, so they talk to whichever Rex server the
  shell's environment names. `calls-check.mjs` of task 41 refuses to run without `REX_SOCKET`. Next step: the same
  refusal in both, and the socket passed to every `rex` call.
- **A page newer than the server loses session messages.** `web/src/features/sessions/events-connection.ts:79`
  drops a message that doesn't fit the page's schema, without a word. Since task 40 the page's schema asks for
  `windows` in a session's message, so a new page on an older server shows no session change at all. Next step:
  decide whether the page says so, reloads, or keeps dropping.
- **A test helper returns before the last answers are applied.** `server/src/domain/status/status-model.test.ts:40`,
  `start()`: it waits until the fake Rex has received every read, not until the model has applied the answers. A
  test that asserts right after it depends on timing. Task 40's one failure in a full run was a real fault in the
  model, but this helper is why it showed only under load.
- **A conflict while a session is made still shows Rex's own sentence.** `server/src/features/sessions/failures.ts`,
  `sessionFailure`: `conflict` passes `err.message` to the page. `layoutFailure` in the same file maps each refusal
  to Oriel's words and logs Rex's. Next step: the same for `sessionFailure`.
- **Rex can undo a close for about a minute.** `session.close_window` and `block.close` take `undoable: true`, and
  `client.undo_close` brings the programs back. Task 41 rules undo out. It matters once the close buttons of tasks
  43 and 44 are drawn: a ✕ without a question is safer with it.
- **Another client can close a tab between Oriel's check and its close.** Rex has no `keep_last` for a window, so
  "the last tab is refused" holds only against Oriel's own calls. Written in task 41's outcome; here so that it is
  found again.
- **The test container knows none of the host's folders.** `compose.yaml:11` gives it a home of its own, so every
  folder on a list shows as missing there. Task 43 can't try a session in a folder on it without a mount of an
  invented folder.
- **`corpus/wiki/rex-api.md` doesn't say that a shell's layout takes `options.cwd`.** The page is at its 200 lines, so
  task 42 wrote it into `access.md`. It belongs in the API page once that one is split.
- **Rex allows two sessions with one label.** Another client can make a second session for a folder between Oriel's
  look and its create, and a session renamed elsewhere loses its folder. Oriel ties a session to a folder by its label
  alone, as task 42 decided.
