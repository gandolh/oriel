# theme 1.0.0 (vendored)

This directory is a built copy of theme, from the libraries repository. It is generated: do not edit these
files. To upgrade, vendor a newer build over this one, then follow the upgrade notes.

- **Version:** 1.0.0
- **Source:** the `libraries` repository, folder `packages/theme/`
- **Upgrade notes:** `packages/theme/CHANGELOG.md` in the same repository
- **Vendored with:** `npm run vendor -- theme lantern/web` in the libraries repository

| File | What it is |
|---|---|
| `theme.js` | Browser bundle: the theme store, its React hooks and the boot script |
| `theme.d.ts` | Its types |
| `theme-vite.js` | Vite plugin: puts the boot script in the page's head |
| `theme-vite.d.ts` | Its types |
| `LICENSE` | MIT |

**The app provides:** React 18 or newer; Vite 6 or newer, for theme-vite.js only.

Import the bundles by relative path. Nothing here needs installing.
