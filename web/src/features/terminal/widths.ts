import { Unicode11Addon } from "@xterm/addon-unicode11";
import type { Terminal } from "@xterm/xterm";

/**
 * Counts characters by Unicode 11's widths, as Rex's terminal does for emoji and CJK, in place of xterm.js's
 * default Unicode 6 where most emoji are one cell. A row that is one cell off puts the rest of it, and a
 * shell's redraw of it, on the wrong cells.
 */
export function countWidthsAsUnicode11(term: Terminal): void {
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
}
