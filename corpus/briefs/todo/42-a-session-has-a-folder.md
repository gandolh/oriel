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
