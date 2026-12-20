---
paths:
  - "web/src/**"
---

# The page (`web/src`)

- The page's parts are ui-sdk (`@ui-sdk/react`, `@ui-sdk/core`, both pinned exactly), a trial since 2026-12-18
  ([ui-sdk-trial](../../corpus/wiki/ui-sdk-trial.md)). They go only through `web/src/components/ui/` wrappers,
  imported from subpaths (`@ui-sdk/react/<part>`); the lint block `oriel/ui-sdk-only-in-wrappers` holds it. Check a
  prop or an attribute in `node_modules/@ui-sdk/react/docs/`, never from memory. The `base-ui` skill still applies
  where a rule doesn't name Base UI's own API.
- A new control gets a line in the agent policy (`web/src/agent/policy.ts`): the bridge refuses anything it doesn't
  list. A field that can hold a secret gets `data-agent-hidden`.
- A brief that touches the page adds what ui-sdk made easier or harder to the trial page.
- Browsers: Chrome and Edge on Windows decide what to build (the page installs from them as a web app);
  Firefox must keep working. Before you use a platform feature newer than Baseline Widely available, read
  the `web-platform` skill.
- Styling is Tailwind 4 in `web/src/styles/index.css`, the one stylesheet. Colours, radii, shadows and type
  sizes come only from its `@theme`; a new token's name also goes in `web/src/lib/cn.ts`'s lists.
- Both themes change when a colour token changes: each is a `light-dark()` pair, `color-scheme` follows
  `data-theme` on `<html>`, and `features/theme` is the only place that sets it. No `dark:` in a class name.
- A feature is `web/src/features/<name>/`, used through its `index.ts`.
- `web/vendor/` is the vendored theme library. Never edit it.
- `npm run check:conventions` runs `check-base-ui` over this folder: it still checks the styling rules, but sees only
  Base UI's imports, so the lint block above is what keeps ui-sdk in the wrappers.
