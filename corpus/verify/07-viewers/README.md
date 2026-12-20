# Brief 07's measurement script

`parse-cost.ts` measures how long the mirror (`server/src/domain/mirror/block-mirror.ts`, with its bounded
counts and 5,000 lines of scrollback) takes at a given size for a seed from a full-screen redraw, DECALN
(`ESC # 8`), the largest repeat the bound lets through and a full-screen one it refuses, ED and EL, a scroll of
the whole screen, a screen of text, and a snapshot with and without a full scrollback. Each line gives the
time until the write's callback and the longest stretch the event loop was blocked (the widest gap between
two `setImmediate` ticks). Results: `corpus/wiki/streams-and-mirror.md`.

It needs no Rex. It measures the xterm mirror, which brief 25 replaced with libghostty on 2026-12-18: run it in a
worktree at commit `cec988c`, the last with that mirror (`git worktree add <folder> cec988c`). From that folder's root,
after `npm install`:

```sh
npx tsc -b shared
node --max-old-space-size=8192 node_modules/.bin/tsx corpus/verify/07-viewers/parse-cost.ts 80x24 250x60 1000x1000
node --max-old-space-size=12000 node_modules/.bin/tsx corpus/verify/07-viewers/parse-cost.ts 5000x5000
```

At 5000x5000 the scrollback runs are skipped and a snapshot alone takes over a gigabyte.
