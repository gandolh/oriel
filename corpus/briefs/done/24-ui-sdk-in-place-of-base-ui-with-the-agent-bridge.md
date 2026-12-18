# Task 24: ui-sdk in place of Base UI, with the agent bridge (a trial)

**Depends on:** [17](../done/17-node-26-15-0-and-npm-11-21-3-in-the-image-and-locally.md) (it changes the same `package.json` files and the lockfile) and [22](../done/22-a-message-box-under-the-terminal.md) (the message box and its off switch, which this moves too).

**Builder:** Opus: a beta library no other app has used yet, and an agent policy in front of the owner's Rex.

**Before you start:** run `brief-board guide`.

## Context

On 2026-12-12 the owner asked to try Vercel's ui-sdk (ui-sdk.dev) in three apps, Oriel, Lectern and Orangery, to learn whether it helps before deciding anything for the other apps. Oriel's Base UI wrappers move to ui-sdk parts now, so the page shell and the briefs after it are built on ui-sdk. The page also gets ui-sdk's agent bridge, so an AI agent in the owner's browser can read the page and open sessions. Each of the three apps records the same measurements on a trial page, so the owner can compare them at the end.

What ui-sdk is:

- Unstyled React parts on one core (`@ui-sdk/react`, `@ui-sdk/core`, Apache-2.0), styled the way Base UI is: `data-*` state attributes, `data-starting-style` and `data-ending-style`, a `render` prop.
- Popups open in the browser's top layer, so there is no `Portal`. `OverlayHost` gives `toast()` and `confirm()`.
- An agent bridge. `createAgent()` lists every ui-sdk control with its state and actions, `act()` runs steps behind an `allow` policy, and `registerTools()` offers both to a browser's own agent through WebMCP (`document.modelContext`). In a browser without WebMCP, `registerTools` does nothing.
- Still a beta: `0.1.0-beta.25`, published 2026-12-10, the 25th beta since 2026-11-12 and about one a week since 2026-12-03.
- Its docs ship inside the package: `node_modules/@ui-sdk/react/docs/` (a page per component under `components/`, `styling-and-animation.md`, `agents.md`), `node_modules/@ui-sdk/core/docs/core.md` (its Testing section has the jsdom stubs) and an agent skill at `node_modules/@ui-sdk/core/skills/ui-sdk/`. Check a prop or an attribute there, never from memory.

## Measured before filing (2026-12-12)

In a copy of this repo, with ui-sdk installed in `@oriel/web`:

- **The wrappers.** `RadioGroup` moved to `@ui-sdk/react/radio` with its props and classes unchanged. `TextField` can't use `FieldControl`: it has no `onValueChange`, so `NewSession`'s test failed, and the bridge can't see a `FieldControl` either. `Field` + `FieldLabel` + `Input` (`@ui-sdk/react/input`), whose `onValueChange` matches, is the fit.
- **The tests.** The web tests in jsdom (`App.test.tsx` with the theme switch, `NewSession.test.tsx`) passed with the ui-sdk parts; these three parts need none of ui-sdk's jsdom stubs. A part that opens a popup needs them (ui-sdk's testing docs, "jsdom").
- **The bridge.** A jsdom test in this setup rendered a button, a text field and the theme switch: `createAgent().snapshot()` named all three (`button`, `input`, `radio`), an allowed `setValue` on the field ran, and a `setValue` on the theme, which the policy left out, came back `ok: false` with the theme unchanged.
- **Bundle.** The same three parts in a Vite 8 build with React 19: React alone is 58.9 KB gzipped; Base UI 1.9.0's parts add 13.9 KB, ui-sdk's 28.1 KB, and ui-sdk's parts with `createAgent` and `registerTools` 49.9 KB. So the swap costs about 14 KB and the bridge about 22 more.
- **The checks.** `tsc`, knip and dependency-cruiser stay clean, and knip doesn't call `@ui-sdk/core` unused (tried in Lectern's copy). `check-base-ui` knows only `@base-ui/react`, so it can't see a ui-sdk import outside `web/src/components/ui/`. The lint block in step 2 caught one.
- **CSP.** Oriel's policy allows inline styles, so ui-sdk's CSS loads either way. The page still gets `<meta property="csp-nonce">` with no `nonce`, as Lectern and Orangery do: ui-sdk then adds its CSS as constructed style sheets, which no policy blocks, so a stricter policy later can't break it.

## What changes

| What | Now | To |
| --- | --- | --- |
| UI parts | `@base-ui/react` 1.9.0 | `@ui-sdk/react` and `@ui-sdk/core` in `web/package.json`, both exactly `0.1.0-beta.25`; `@base-ui/react` removed |
| `web/src/components/ui/` | Base UI wrappers (`Button`, `RadioGroup`, `TextField`, and what Task 22 adds) | ui-sdk wrappers with the same names, props and look |
| `web/src/styles/index.css` | `@import "tailwindcss"` first | `@import "@ui-sdk/core/layer.css";` above it, so ui-sdk's `ui-sdk` layer comes first and every utility still wins |
| `web/index.html` | no CSP meta | `<meta property="csp-nonce">`, no nonce |
| The bridge | none | `web/src/agent/`: the bridge, the policy, its tests; `registerTools` in `main.tsx` |
| `.claude/rules/web.md` | "Read the `base-ui` skill … Base UI goes only through … wrappers" | ui-sdk goes only through the wrappers, the trial page, and the policy line for new controls |

## The base-ui skill in the trial

The skill still applies, except where a rule names Base UI's own API.

| Rule | In the trial |
| --- | --- |
| 1, pin exactly | Pin both ui-sdk packages exactly. `@ui-sdk/react` asks for `@ui-sdk/core` with a caret on a prerelease, which would float to the next beta. No bump during the trial; a needed bump is one brief for all three apps. |
| 2 and 3, a part's subpath, only in `web/src/components/ui/` | The same for `@ui-sdk/react/<part>`, held by the lint block in step 2, since `check-base-ui` can't see these imports. |
| 4 to 7, Tailwind, one stylesheet, tokens, motion | The same. Some attribute names differ from Base UI's (`data-pressed`, `data-open`, `data-checked`): read each component's Styling section. |
| 8, Portal and the z scale | Not needed for ui-sdk popups: they open in the top layer. |
| 9, `render` | The same prop. |
| 11 to 17 | The same. Rule 14's theme store stays in `web/src/features/theme` with the vendored theme library. |

`check-base-ui` stays in `check:conventions`, since rules 5, 6, 11 and 14 still apply. Rules 1, 2, 3, 9 and 10 have nothing left to find, because they look for `@base-ui/react`.

## The agent policy

The owner's call on 2026-12-12: all three apps get the bridge. In Oriel an agent may open sessions, and later tabs, and never close anything or type into a terminal.

- The bridge's `allow` refuses every step unless the policy lists its component, action and label. The default is deny, so a control a later brief adds stays refused until that brief lists it.
- **Allowed:** pressing a session in the list, which opens it in the page; filling "New session" and pressing "Make a session", which makes a new session and touches no other. Each session button gets the accessible name "Open <label>", with the label still the visible text, so an agent can't confuse it with another control and the name still holds what a person sees.
- **Refused:** the theme switch, the message box's off switch, and anything that closes, renames or removes. None of those last exists yet; the page shell and the management brief add them, still refused.
- **Hidden:** the message box gets `data-agent-hidden`. It types into a terminal, and it can hold a password typed for `sudo`, so an agent neither reads nor fills it.
- `registerTools(agent, { allow: (step) => !step.confirm })` in `main.tsx`, once. The bridge's own `allow` is the policy, so this one only refuses a step on a `data-agent-confirm` control, and Oriel has none.
- The sign-in screen has no field (the code comes in the link), so there is nothing secret to mark.

## Files you OWN

- `web/package.json`, `package-lock.json`, `web/index.html`, `eslint.config.js`
- `web/src/components/ui/`, `web/src/styles/index.css` (the one import line), `web/src/main.tsx`
- `web/src/agent/` (new): the bridge, the policy and its tests
- `web/src/features/sessions/SessionList.tsx` (the accessible names) and `SessionList.test.tsx` (it finds the buttons by name, so it looks for "Open work" now), `web/src/features/compose/` (the `data-agent-hidden` mark), and a caller elsewhere in `web/src/` only where a wrapper's props had to change
- `.claude/rules/web.md`
- `corpus/wiki/ui-sdk-trial.md` (new), `corpus/wiki/architecture.md` (the `web/` row and the checks), `corpus/wiki/status.md`, `corpus/log.md`, `corpus/index.md`

## Files you must NOT touch

- `server/`, `shared/`: nothing on the server changes, the CSP included
- `web/vendor/`, `vendor/house-style/`, the tokens' values

## What to do

1. **Before.** `npm run build`, then write down for the trial page the gzipped size of the JS under `web/dist/assets/` (`gzip -9` of each file, summed, and the main entry on its own) and `wc -l web/src/components/ui/*.tsx`. Take shots of the session list with a session open, the new-session form with an error showing, and the message box, in light and dark at 1280 x 800, into a scratch folder outside the repo. Shots of this machine show the real prompt: never commit them, and delete them when the brief is done.
2. **The swap, one commit.** Install both packages in `@oriel/web` with `--save-exact` and uninstall `@base-ui/react`. Add the `layer.css` import above Tailwind's and the meta tag. Rewrite each wrapper on ui-sdk parts, keeping its exported name, props and classes; `TextField` becomes `Field` + `FieldLabel` + `Input`, and the message box's field from Task 22 moves to ui-sdk's `Textarea` the same way. Change a state variant only where ui-sdk names the attribute differently. Add this block to `eslint.config.js`, after `...houseStyle(...)`:

   ```js
   {
     name: "oriel/ui-sdk-only-in-wrappers",
     files: ["web/src/**/*.{ts,tsx}"],
     ignores: ["web/src/components/ui/**", "web/src/agent/**"],
     rules: {
       "no-restricted-imports": [
         "error",
         { patterns: [{ group: ["@ui-sdk/*"], message: "Import ui-sdk only in a wrapper under web/src/components/ui." }] },
       ],
     },
   },
   ```

   Build and write down the JS size again. Rewrite `.claude/rules/web.md`'s first rule for ui-sdk: parts only through the wrappers, from subpaths; a new control gets a line in the agent policy; a brief that touches the page adds what ui-sdk made easier or harder to `corpus/wiki/ui-sdk-trial.md`.
3. **Parity.** Take the same shots again and compare them. A difference is a bug in the swap, unless a ui-sdk part draws something Base UI didn't; the trial page names each one that stays. Walk the page on the test container (`npm run test:up`, then `npm run link -- --test`) with the keyboard: the theme switch with the arrow keys, making a session labelled `oriel-test-ui-sdk`, opening it, the message box's Enter, Shift+Enter and Escape. Close the test session afterwards and `npm run test:down`. Touch no other session.
4. **The bridge, a second commit.** `web/src/agent/` holds `createAgent` with the policy above and an agent test in jsdom. The test renders the session list, the new-session form, the theme switch and the message box with a mocked `fetch`, as `App.test.tsx` does; it never reaches Rex. Every control in the snapshot has a name. The message box isn't in it. Opening a session and making one run. A theme change and a press on the off switch are refused and change nothing. Register the tools in `main.tsx`. Build again and write down the JS size once more, so the swap's cost and the bridge's stay apart.
5. **WebMCP.** A second test defines `document.modelContext` with a `registerTool` that keeps what it's given, runs `registerTools`, then calls the kept tools: `snapshot` lists the page's controls, an allowed `act` opens a session (the mocked `fetch` sees it), and a refused one leaves the theme as it was. Oriel has no Playwright, and the dev server talks to the owner's Rex, so this one runs in jsdom too.
6. **The trial page.** `corpus/wiki/ui-sdk-trial.md`, with these headings, the same in all three apps: *Before and after* (JS gzipped, main entry and total, before, after the swap and after the bridge; wrapper lines), *What the checks no longer see*, *What was easier*, *What was harder or broke* (each ui-sdk bug with a short reproduction and the version), *The agent policy* (the table as built), *Verdict* (keep or go back, and why, in two sentences at most; the owner decides after all three). Add it to the index with `bash corpus/lint.sh --index`.

## Decisions: all settled, none open

- **The bridge is in** (owner, 2026-12-12), with the open-but-never-close-or-type policy above.
- **The look doesn't change.** This tries a library; the page shell restyles everything later.
- **The theme store stays** in `web/src/features/theme`.
- **Later briefs build on ui-sdk** while the trial runs: the page shell and the briefs after it use ui-sdk parts through the wrappers, and add their controls to the policy.
- **Going back** is a revert of the two commits.

## Acceptance

- `npm run check` passes.
- `web/package.json` has `"@ui-sdk/react": "0.1.0-beta.25"` and `"@ui-sdk/core": "0.1.0-beta.25"` and no `@base-ui/react`; `grep -r "@base-ui" web/src .claude` finds nothing.
- The after shots match the before shots, or the trial page names each difference. The shots are deleted.
- The keyboard walk on the test container passes, and only `oriel-test-` sessions were made and closed.
- The lint block refuses an `@ui-sdk/*` import outside `web/src/components/ui/` and `web/src/agent/`: tried once, then removed.
- The agent test and the WebMCP test pass; the agent test fails when the policy allows the theme, or when the message box loses `data-agent-hidden`.
- Every heading of `corpus/wiki/ui-sdk-trial.md` is filled; `bash corpus/lint.sh` passes.
- The ticket ends in Ready for deploy. The owner moves the stable service with `npm run service:update`.

## Outcome (2026-12-18)

Built as decided, in two commits (the swap, then the bridge), in a Linux cloud container against a Rex 1.0.1 (API
revision 31) started there for the purpose, not the owner's. `brief-board` isn't installed in that container, so
`brief-board guide` wasn't run and the ticket wasn't moved.

- **Sizes**, gzipped: main entry 115,461 bytes and total 234,460 before; 132,325 and 251,801 after the swap; 154,032
  and 273,505 after the bridge. Wrapper lines 155, then 157. All on the trial page
  ([ui-sdk-trial.md](../../wiki/ui-sdk-trial.md)).
- **Parity.** The six after shots were the same as the before shots, pixel for pixel; the shots were deleted.
- **The keyboard walk** passed its ten steps (theme by arrow keys, making and opening `oriel-test-ui-sdk`, the
  box's Enter, Shift+Enter and Escape, the sent text read back with `rex capture`), but not on the test container:
  the container has no Docker daemon, so it ran on the built server started directly on 127.0.0.1 with a scratch
  secret file. Only `oriel-test-` sessions were made, and each was closed.
- **The lint block** refused an import from `features/sessions/` once and allowed one in `agent/`; both were removed.
- **The bridge.** `web/src/agent/` holds the policy, the bridge, a page harness for the tests and the two tests. The
  agent test failed when the policy allowed the theme and when the box lost `data-agent-hidden`, both tried. Opening
  a session through the bridge also says it seen, as a person's open does. The built page loaded in Chromium with no
  errors and no `document.modelContext`, so nothing was registered there.
- **Beyond the brief.** `.claude/rules/web.md`'s check-base-ui line now says that check sees only Base UI's imports.
  `npm audit` reports a critical advisory for `vite` 8.3.5, there before this brief, filed as a
  [todo](../../todos/vite-dev-server-advisory.md). `message-box.md` still calls `TextArea` and `Switch` Base UI
  wrappers; it was outside this brief's files.
- **Acceptance.** `npm run check`: typecheck, lint, format and conventions pass; 64 files, 571 tests (62 and 563
  before), all passing but the 13 that need `::1`, which the container lacks, as before. `grep -r "@base-ui" web/src
  .claude` finds nothing. The deploy is the owner's `npm run service:update`.
