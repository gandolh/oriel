---
summary: The ui-sdk trial in Oriel, built by brief 24 on 2026-12-18. The page's five wrappers moved from Base UI 1.9.0 to ui-sdk 0.1.0-beta.25 (@ui-sdk/react and @ui-sdk/core, pinned exactly) with the same names, props, classes and look, and the page gained ui-sdk's agent bridge behind a default-deny policy (an agent may open a session and make one; the theme and the message box's and the avatars' off switches are refused; the message box is hidden). The JS it cost (gzipped, main entry and total, before, after the swap and after the bridge), what the checks no longer see, what was easier, what was harder, the policy as built, and the verdict, under the same headings Lectern and Orangery use; then what each later brief that touched the page found (23, the avatars).
updated: 2026-12-21
---

# The ui-sdk trial

On 2026-12-12 the owner asked to try ui-sdk in three apps (Oriel, Lectern and Orangery) before deciding anything for
the others. Each app records the same measurements under the same headings, so they can be compared at the end. In
Oriel, brief 24 did it in two commits, the swap and the bridge; going back is a revert of those two. The rules for
the page during the trial are in `.claude/rules/web.md`.

Versions: `@ui-sdk/react` and `@ui-sdk/core` `0.1.0-beta.25`, both pinned exactly in `web/package.json`. On
2026-12-18 npm's `latest` tag was still beta.25 and its `beta` tag beta.26; no bump during the trial.

## Before and after

JS under `web/dist/assets/`, each file `gzip -9`, in bytes, from a clean `npm run build` (Vite 8, React 19). The
total also holds the terminal's chunk (xterm.js and its addons, 118,997 bytes, the same in all three builds).

| Build | Main entry | Total | Change in the total |
| --- | --- | --- | --- |
| Before: Base UI 1.9.0 | 115,461 | 234,460 | |
| After the swap: ui-sdk's parts | 132,325 | 251,801 | +17,341 (+16,864 in the main entry; ui-sdk also splits off a 475-byte `announce` chunk) |
| After the bridge: `createAgent`, `registerTools` | 154,032 | 273,505 | +21,704 |
| 2026-12-21, before Vite 8.4.4 (after brief 23's avatars) | 161,871 | 281,343 | +7,838 since the bridge |
| 2026-12-21, after Vite 8.4.4 (brief 26) | 160,514 | 279,239 | -2,104 |

The 2026-12-21 rows are Vite 8.3.5 and 8.4.4 on the same tree, the terminal's chunk 118,997 before and 118,247 after. The 2.1 KB
fall comes from the bundler: `npm install` moved rolldown from 1.3.4 to 1.5.1 with Vite 8.4.4, and the app's source is the same.

Measured before the brief was filed, in a smaller build of three parts, the swap cost about 14 KB and the bridge
about 22; here, in the total, they cost 17.3 and 21.7.

The wrappers in `web/src/components/ui/`: 155 lines before (Button 28, RadioGroup 36, Switch 23, TextArea 47,
TextField 21), 157 after (RadioGroup 37 and TextField 22). The bridge, `web/src/agent/`, is 73 lines without its
tests (`bridge.ts` 17, `policy.ts` 55, `index.ts` 1).

Shots of the session list with a session open, the new-session form with an error, and the message box, in light and
dark at 1280 x 800, were pixel for pixel the same before and after the swap: every class stayed, and the two state
attributes the wrappers style, `data-checked` and `data-disabled`, have the same names in ui-sdk.

## What the checks no longer see

`check-base-ui` still runs in `npm run check:conventions` and still checks the stylesheet, colour tokens, native
dialogs, the theme store and focus rings (its rules 5, 6, 11, 14 and 18). The rules that look for `@base-ui/react`
find nothing now:

- **Rule 1, pinned exactly.** Nothing checks that the two ui-sdk pins stay exact. It matters more than it did:
  `@ui-sdk/react` asks for `@ui-sdk/core` with `^0.1.0-beta.25`, which on a prerelease floats to the next beta.
  `npm ls` shows one core, deduped, only because `web/package.json` pins it.
- **Rule 2, a part's subpath.** ui-sdk's package has no root export (69 subpaths, no `.`), so an import of the root
  fails the build; the package does this rule's job.
- **Rule 3, only in the wrappers.** The ESLint block named "oriel/ui-sdk-only-in-wrappers" in `eslint.config.js` does it
  now, for `@ui-sdk/*` anywhere in `web/src/` but `web/src/components/ui/` and `web/src/agent/`. Tried once with an
  import in `web/src/features/sessions/`: refused with its message.
- **Rules 9 and 10, a `render` that nests a button in a trigger, a select without items.** Nothing checks these for
  ui-sdk. Oriel has no trigger and no select yet; the page shell is the first brief that needs them.

The agent policy has no check: a control nobody listed is refused, which fails safe, and the rule in
`.claude/rules/web.md` reminds a brief to list a new one. knip, dependency-cruiser and `tsc` found nothing new, and
knip doesn't call `@ui-sdk/core` unused, though the code imports it only in the stylesheet (`layer.css`).

## What was easier

- **The bridge came with the parts.** `createAgent().snapshot()` listed every control with its name, value and
  actions, and the policy is three lines in front of it. A test drives the page through the bridge in jsdom with no
  stubs.
- **No jsdom stubs for the parts.** None of the five opens a popup, so the web tests passed unchanged, but one.
- **Docs inside the package**, a page per part with its props and a Styling section, so every prop was checked
  offline against the installed version.
- **`Field`, `FieldLabel` and `Input` or `Textarea`** took `TextField`'s and `TextArea`'s props with no change at a
  caller; `Button` defaults to `type="button"`.
- **A ready submit key.** ui-sdk's `Textarea` has `submitShortcut` and `onSubmit(value)`, which skip a composing
  input method. The message box still handles Enter itself, since it also owns Up, Down and Escape; a later brief
  can use it.

## What was harder or broke

No ui-sdk bug was found in the five parts or the bridge. These cost time, all on `0.1.0-beta.25`:

- **`Input` and `Textarea` listen to `input`, not `change`.** A test that typed with
  `fireEvent.change(field, { target: { value: "one\ntwo" } })` no longer reached `onValueChange`; `fireEvent.input`
  does, and so does `userEvent.type`. One line in `MessageBox.test.tsx` changed.
- **`RadioGroup`'s `onValueChange` passes `T | null`** (null checks nothing). The wrapper drops a null to keep its
  `(value: T) => void`, so `ThemeSwitch` is unchanged.
- **`Textarea`'s own props.** Its `defaultValue` is a string only and its `onSubmit` takes the value, not a form
  event, so `TextAreaProps` leaves both out of the native textarea's props it spreads.
- **The caret on core**, above: the exact pin is what holds the two packages together.
- **The policy sees a name, not an element.** `allow` gets the step's component, action and label; to tell a
  session's entry from any other button named "Open …", the policy looks for a `data-session-entry` element with that
  name.

## The agent policy

As built in `web/src/agent/policy.ts`. The bridge's `allow` refuses every step a line doesn't list; the tools offered
through WebMCP (`registerTools` in `main.tsx`) add an `allow` that refuses a step on a `data-agent-confirm` control,
and the page has none. Without WebMCP in the browser, nothing is registered.

| Control (its name to an agent) | Component, action | Verdict | What it does |
| --- | --- | --- | --- |
| A session in the list ("Open work") | `button`, `press` | allowed | opens that session in the page: attaches it, then tells Oriel it was seen, as a person's open does |
| "New session" | `input`, `setValue` | allowed | fills the label of the session to make |
| "Make a session" | `button`, `press` | allowed | makes a session with that label, touching no other |
| "Theme" | `radio`, `setValue` | refused | |
| "Message box", the off switch | `switch`, `setChecked` | refused | |
| "Avatars", the off switch | `switch`, `setChecked` | refused | |
| The message box and its Send button | | hidden (`data-agent-hidden`) | not listed; a step that names it is told it isn't available to agents |

Nothing that closes, renames or removes exists yet; when the page shell and the management brief add those, they
stay refused. Two tests hold it, both in jsdom with a fake Oriel behind `fetch`: `agent.test.tsx` through the bridge
(it fails if the policy allows the theme, or if the box loses `data-agent-hidden`; both tried) and `webmcp.test.tsx`
through the tools a fake `document.modelContext` kept.

## Verdict

Keep: the swap was invisible on the page and cost about 17 KB, and the bridge gave an agent a safe, tested way in for
about 22 KB more. The risk is the beta's pace, which the exact pins hold until the owner decides after all three apps.

## Later briefs

**23, the avatars (2026-12-18).** The only part it used is `Switch`, through its wrapper, for the Avatars switch in the
header. Easier: the switch reached the bridge's snapshot with no code, and the default-deny policy refused it with no new
line; the agent test only had to name it and check it stays on. The avatars are plain elements in an `aria-hidden`
layer, not ui-sdk parts, so an agent doesn't see them, and the session list opens the same sessions. Harder: nothing
new; the two tests that list every control the bridge sees both needed the new name ([avatars.md](avatars.md)).

**27, the refused paste (2026-12-21).** No ui-sdk part was involved: the notice is the terminal's own line, and the check moved to a shared helper in `web/src/lib/`.

**28, emoji widths (2026-12-21).** No ui-sdk part was involved: the change is an xterm.js addon in the terminal's own chunk.
