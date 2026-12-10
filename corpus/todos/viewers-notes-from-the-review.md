---
title: Notes for the viewers brief from the 2026-12-06 review
created: 2026-12-06
status: promoted
---

Promoted on 2026-12-09 into [brief 07](../briefs/done/07-viewers.md), all but the browser's CSI bound (the last item),
which [brief 08](../briefs/done/08-terminal.md) (the terminal) closed the same day:
`web/src/features/terminal/bounded-counts.ts`.

Fold these into brief 07 (viewers) when it is written:

- The dev proxy in `web/vite.config.ts` forwards `/api` without `ws: true`, so the viewer socket won't pass
  through Vite.
- `onOutput` fans out synchronously to every viewer and the mirror has no flow control: a slow viewer needs a
  backlog cap and a policy (drop its backlog and redraw it from the mirror).
- The viewer socket echoes its own protocol name; the key arrives as the `oriel.key.<key>` protocol entry
  (brief 06).
- `SessionModel.attach` only adds; decide whether a session no viewer shows stays attached.
- A 1013 restart storm has no rate limit (streams-and-mirror.md lists it as not built).
- Parse cost: sequences that multiply work (DECALN, REP) at sizes up to 5000x5000, and the re-seed path,
  were not measured; measure before fan-out.
- The browser's xterm.js 6 trusts CSI counts the same way the server's mirror did (a program's
  `ESC[2147483647S` freezes the tab); the viewer or terminal brief bounds them as `server/src/domain/mirror/
  bounded-counts.ts` does, and the page must not hand raw program bytes to an unguarded terminal.
