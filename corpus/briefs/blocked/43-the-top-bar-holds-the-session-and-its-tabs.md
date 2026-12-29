# Task 43: The top bar holds the session and its tabs

**Blocked by:** the owner's yes to its drawing on the design board

**Depends on:** tasks 40, 41 and 42.

**Builder:** Opus: the page's whole frame changes, on a desktop and on a phone.

**Before you start:** run `brief-board guide`, and read
[rex-app-layout-2026-12.md](../../wiki/rex-app-layout-2026-12.md) and [decisions.md](../../wiki/decisions.md), "The
page follows the Rex app as the owner uses it".

Filed 2026-12-29.

## Context

The owner, 2026-12-29: "the oriel web app to be similar to the rex win app", "on the sessions i can choose between my
root directories. claude sessions are tabs and each session has it's own tabs."

Today the page has a header with three switches, a sidebar with the sessions and a form, and one terminal
(`web/src/App.tsx`). The Rex app has no sidebar. Its top bar holds the session's label over its host, the session's
windows as tabs, and a "+".

## To draw

The whole page at 1280 in light and at 390 in dark, on Oriel's real page with its own components and tokens. Demo
content: two sessions with invented names, the chosen one with three tabs. One tab runs Claude Code and is working,
one is done and unseen, one is a plain shell.

- **The bar, from the left:** Oriel's logo. A menu button that holds the three switches of today's header, the health
  line and the sign-out. The session: its label over the words for the machine. Then the tabs. Then "+".
- **A tab:** an icon when Claude Code runs in it, in the colour of its status from the feed; its title, which is the
  window's label or else the terminal's title, cut with "…"; a ✕ on the chosen tab and on the one under the pointer.
- **The session opened:** a list. The open sessions first, each with its status. Then the folders of the list that
  have no session yet, each with "open". Last, "a session without a folder".
- **No sidebar.** The terminal takes its width. The avatars' strip and the message box stay under the terminal.
- **At 390:** the logo, the session and one control that names the tab, "2 of 3", and opens the list of tabs. Then "+".
- **A second picture of the bar alone** with eight tabs, to show what happens when they don't fit.

The note beside the drawing asks one thing: the Rex app has three small icons after its logo, and nobody here knows
what they do. They are left out unless the owner names what one should do in Oriel.

## Decisions

Settled, whatever the drawing changes in the look:

- **A tab is a window of the session in Rex,** in Rex's order. Oriel makes up no tabs of its own.
- **Choosing a tab never changes what another client of the session shows** (task 41 found out how).
- **"+" opens a window in the session's folder** (task 42). The last tab has no ✕.
- **Renaming a tab** is a double click on its title, with Enter to keep and Escape to drop.
- **The browser's own keys stay the browser's.** Ctrl+W, Ctrl+T and Ctrl+N never reach a page in a browser tab, so
  Oriel's keys for tabs sit behind Ctrl+B as [decisions.md](../../wiki/decisions.md) says: `c` new, `x` close, `n` and
  `p` next and previous, a digit for that tab.
- **The browser tab's title** is the chosen tab's title, then "Oriel".
- **Every new control has its line in the agent's policy,** as `.claude/rules/web.md` asks.
- **No capture of a real screen goes into the repository.** The drawing and the builder's screenshots use demo
  sessions.

Open until the drawing has its yes: the look, and with it the files, the steps and the acceptance.

## Files you OWN

To be listed after the yes. Either way: `web/src/App.tsx`, `web/src/features/sessions/`, a new feature folder for the
bar, `web/src/agent/policy.ts`, `web/index.html`, their tests, `corpus/wiki/overview.md`, `corpus/wiki/status.md`,
`corpus/log.md`.

## Files you must NOT touch

- `server/`, `shared/`, the terminal, the mirror, the message box and the avatars, but where the frame around them
  moves.

## Acceptance

To be written after the yes. It will hold at least:

- [ ] The builder's screenshots stand beside the drawing, at 1280 in light and at 390 in dark.
- [ ] Three tabs made in Rex show as three tabs, and a tab made with "+" starts its shell in the session's folder.
- [ ] Nothing in the bar is cut or scrolls sideways at 360 px.
- [ ] `npm run check` passes, but for the tests that need `::1` where the machine lacks it.
