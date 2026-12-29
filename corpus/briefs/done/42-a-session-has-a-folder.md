# Task 42: A session has a folder

**Depends on:** task 41.

**Builder:** Sonnet: one small file to read, one field on a request and one new route.

**Before you start:** run `brief-board guide`, and read
[rex-app-layout-2026-12.md](../../wiki/rex-app-layout-2026-12.md), "A session stands for a folder".

Filed 2026-12-29. Line numbers are from that day.

## Context

The owner picks a session by its root folder: "on the sessions i can choose between my root directories". Rex keeps
no folder on a session. In the owner's Rex setup a config file adds the rule: one session per folder, named after the
folder, and every new tab starts there. Oriel can't use that file. It needs the rule itself.

Today a new session gets a label and nothing else (`shared/src/sessions.ts:11-14`,
`server/src/features/sessions/routes.ts:74-78`), so its shell starts wherever Rex starts shells.

This task is the server's half. The page's switcher is drawn first and built by task 43.

## Decisions

All settled. None of them is open.

- **Oriel has a list of folders of its own:** a text file `folders` beside its secret file, in
  `$XDG_CONFIG_HOME/oriel/` or `~/.config/oriel/`. One path a line, absolute or beginning with `~/`. Empty lines and
  lines beginning with `#` are skipped. A missing file is an empty list. `ORIEL_FOLDERS_FILE` names another file.
- **The file is read when it is asked for,** not watched and not cached. It is a few lines.
- **A session belongs to the folder whose last part is its label.** A session named `atlas` belongs to
  `~/code/atlas`. That is the rule Rex setups of this kind use, and it needs nothing stored.
- **Two folders with the same last part:** the first in the file has the session. The second is listed as taken, and a
  session can't be made for it.
- **`GET /api/folders`** gives each folder: its name, its path as written, whether it exists, and the id of its
  session if one is open.
- **A new session may name a folder from the list.** It then gets the folder's name as its label and one window whose
  shell starts there. A folder that isn't on the list, doesn't exist or already has a session is refused with a code
  for each. A session without a folder is made as today.
- **A new window and a new pane** (task 41) start in the session's folder when it has one.
- **No path from the page is ever used as it is.** The page sends the folder's place in the list and its name, and the
  server takes the path from the file.
- **Oriel never writes the file.** The README says where it is and what a line looks like.

## Files you OWN

- `server/src/config.ts` and a small module for the list, with tests
- `shared/src/sessions.ts`, `server/src/features/sessions/` and their tests
- `web/src/lib/api.ts`: the two calls as functions, used by nobody yet
- `README.md` or the page under `docs/` that lists the settings
- `corpus/wiki/architecture.md` (the settings table), `corpus/wiki/access.md`, `corpus/wiki/status.md`,
  `corpus/log.md`

## Files you must NOT touch

- Every component of the page. The form for a new session stays as it is.
- The owner's Rex config, and any file outside the repository but the test's own temp files.

## What to do

1. The list first, with tests: comments, `~/`, a missing file, a folder that is gone, two with one name.
2. The route and the field, with tests against the fake Rex: the label, the shell's start folder, each refusal.
3. Give task 41's new window and split the session's folder.
4. On a scratch Rex server with a temp list: make a session for a folder, open a tab in it, and read `pwd` from both
   shells.
5. The settings table, the README's lines, the log entry and the status line.

## Acceptance

- [ ] A session made for a folder has the folder's name, and `pwd` in its first shell and in a new tab is the folder.
- [ ] A folder that isn't on the list is refused, whatever the page sends.
- [ ] Without the file everything works as before this task.
- [ ] No pixel of the page differs.
- [ ] `npm run check` passes, but for the tests that need `::1` where the machine lacks it.

## Outcome (2026-12-30)

Built in the commit that ends in "(brief 42)". Nothing on the screen changed.

- **The list** is read by `server/src/lib/folders.ts` at every request that needs it. The rules of a line are in
  [architecture.md](../../wiki/architecture.md#the-list-of-folders).
- **A line with `..`** is skipped, wherever the `..` stands, and so is one with a `.` part: the path would name another
  folder than its last part says. A relative path, `~` alone, `/` and another user's `~name/` are skipped too. A skipped
  line doesn't count as a place in the list.
- **The routes**: `GET /api/folders`, and a `folder` in the body of `POST /api/sessions`
  ([access.md](../../wiki/access.md#the-routes-for-folders)). The page sends the folder's place and its name, and both
  must fit the file as it is then. The refusals are `folder_not_listed` (404), `folder_missing` (409) and `folder_taken`
  (409), in Oriel's words.
- **One session per folder** holds for Oriel's own calls: they run one after the other, and Rex is asked for its
  sessions before each. Another client can make a session of the same name in between, since Rex allows two.
- **New tabs and panes** get the folder from the session's label, so a session made elsewhere and named after a folder
  has it too, and a renamed session loses it. When the folder is gone, the shell starts where Rex starts shells.
- **For task 43**: `getFolders` and `createFolderSession` in `web/src/lib/api.ts`. `place` is the index in the answer.
- **Beyond the brief's text.** `folder` with a `label` beside it is a 400. A list that can't be read counts as empty,
  with a warning in the log, so that a new tab still opens. `GET /api/folders` answers 503 while Rex is down, as the
  session list does, since no folder's session is known then.
- **Deviations.** `server/src/lib/errors.ts`, `server/src/app.ts`, `server/src/domain/rex/` and the test helpers
  changed too: the codes, the setting and the two places that start a shell live there. The access page had reached
  its length limit, so its part on the loopback addresses is now
  [loopback-and-link-check.md](../../wiki/loopback-and-link-check.md).

Checks. None ran on the test container: a server started from the checkout and a scratch Rex server took its place, with
a list of invented folders.

- [x] A session made for a folder has the folder's name, and `pwd` typed in its first shell and in a new tab answered the
  folder. The same is a test against the real Rex now, with a new pane beside them (`npm run test:rex`, 18 passed).
- [x] A folder that isn't on the list is refused, whatever the page sends: a place past the end, a name that doesn't fit
  its place, a path as the name, `../`, a path beside the folder (the routes' tests).
- [x] Without the file the list is empty, a session is made with the same call to Rex as before, and a new tab and a new
  pane name no folder (the routes' tests).
- [x] No pixel of the page differs, by reading the change: no component and no stylesheet is in it.
- [ ] `npm run check` was not run in full here. `check:fast`, `check:conventions` and the tests of the touched files
  passed.

Owner step: none.
