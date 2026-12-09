import type { BlockTheme } from "@oriel/shared";
import type { ITheme } from "@xterm/xterm";

const ANSI = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

/** Rex's colours for a block as xterm.js takes them; what Rex leaves out keeps the page's own. */
export function xtermTheme(theme: BlockTheme | null, page: ITheme): ITheme {
  if (!theme) return page;
  const result: ITheme = { ...page };
  if (theme.foreground) result.foreground = theme.foreground;
  if (theme.background) result.background = theme.background;
  result.cursor = theme.cursor ?? result.foreground;
  const palette = theme.palette ?? [];
  ANSI.forEach((name, index) => {
    const colour = palette[index];
    if (colour) result[name] = colour;
  });
  if (palette.length > ANSI.length) result.extendedAnsi = palette.slice(ANSI.length);
  return result;
}

/**
 * The page's own terminal colours, read from the terminal's frame: its background and text colours, and the focus
 * token as its outline colour for the selection (xterm.js makes an opaque selection colour translucent).
 */
export function pageTheme(frame: Element): ITheme {
  const style = getComputedStyle(frame);
  return {
    background: style.backgroundColor,
    foreground: style.color,
    cursor: style.color,
    selectionBackground: style.outlineColor,
  };
}
