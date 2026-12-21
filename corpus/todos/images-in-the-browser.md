---
title: Kitty pictures in the browser, a spike
created: 2026-12-17
status: promoted
---

**Promoted on 2026-12-20 to [brief 29](../briefs/done/29-spike-kitty-pictures-in-the-page.md), on the owner's call to run the spike now. Its "Related, smaller" fix was built by brief 25 (the mirror re-seeds after an APC `G`). Brief 29 ran on 2026-12-21; its build is [kitty-pictures-in-the-page.md](kitty-pictures-in-the-page.md).**

Found by [brief 19](../briefs/done/19-spike-kitty-images-and-what-rex-tells-programs.md)
([terminal-features.md](../wiki/terminal-features.md)): Rex answers the Kitty graphics query with OK, programs that
show pictures send them, the bytes reach Oriel unchanged, and xterm.js 6 drops them. leaf says its custom fonts need
Kitty graphics, so in Oriel they would not show (not tried: leaf isn't installed).

## The spike

Compare four ways to draw a block in the page with its pictures, on the same picture program in an `oriel-test-`
session:

- wterm with `@wterm/ghostty`;
- ghostty-web;
- a renderer of our own over libghostty's render state (`ghostty_render_state_*`, with its image iterator), in a wasm
  built with Kitty graphics on. Ghostty's prebuilt wasm files have them off (`ghostty-vt.wasm` on 2026-12-16 and
  2026-12-17, `ghostty-vt-small.wasm` on 2026-12-17), so this means building libghostty-vt from source with Zig;
- xterm.js kept for text, with the pictures drawn in a layer of our own above it.

For each, measure the bundle size, what a block costs to draw at 80x24 and 250x60, whether the picture shows, whether
the rows after it land where Rex puts them, and what keyboard, selection, copy and the mouse lose against today's page.

## Questions it has to answer

- **A viewer that joins later.** Rex's snapshot keeps a picture's pixels; its vt redraw doesn't. The page would need
  either the snapshot itself, or a server mirror that keeps pictures (a libghostty mirror with Kitty graphics on).
  This ties the spike to brief 18's pending decision.
- **Pictures sent as a path.** Rex accepts a PNG file (`t=f`) and a temporary file (`t=t`); the stream then carries
  only the path. Showing those would mean Oriel's server reading files a program names, a security call for the
  owner, or leaving them out.
- **Limits.** A picture is up to megabytes of base64 through the viewer socket, whose messages stop at 64 KiB.

## Related, smaller

The rows after a picture land 3 rows high (for a 4-row picture) on the page and in the server's mirror until a resize
or a fresh stream redraws them. Treating an APC `G` in the program's bytes as a trigger for the mirror's quiet re-sync
would repair the layout within 300 ms without drawing the picture. That is a fix of its own, worth doing first.
