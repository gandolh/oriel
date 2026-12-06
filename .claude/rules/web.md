---
paths:
  - "web/src/**"
---

# The page (`web/src`)

- Read the `base-ui` skill before you add or change a component. Base UI goes only through
  `web/src/components/ui/` wrappers, imported from subpaths.
- Browsers: Chrome and Edge on Windows decide what to build (the page installs from them as a web app);
  Firefox must keep working. Before you use a platform feature newer than Baseline Widely available, read
  the `web-platform` skill.
- Styling is Tailwind 4 in `web/src/styles/index.css`, the one stylesheet. Colours, radii, shadows and type
  sizes come only from its `@theme`; a new token's name also goes in `web/src/lib/cn.ts`'s lists.
- Both themes change when a colour token changes: each is a `light-dark()` pair, `color-scheme` follows
  `data-theme` on `<html>`, and `features/theme` is the only place that sets it. No `dark:` in a class name.
- A feature is `web/src/features/<name>/`, used through its `index.ts`.
- `web/vendor/` is the vendored theme library. Never edit it.
- `npm run check:conventions` runs `check-base-ui` over this folder.
