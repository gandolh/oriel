/** Drops trailing empty lines, then keeps the last `rows` of what is left. Each line loses its trailing spaces. */
export function screenTail(lines: readonly string[], rows: number): string[] {
  let end = lines.length;
  while (end > 0 && (lines[end - 1] ?? "").trimEnd() === "") end -= 1;
  return lines.slice(Math.max(0, end - rows), end).map((line) => line.trimEnd());
}

/**
 * Whether two renderings of one screen agree. Rex's text trims trailing empty rows, so a screen that is not
 * full compares by its last non-empty rows rather than by padding one side.
 */
export function sameScreen(mirrorLines: readonly string[], rexText: string, rows: number): boolean {
  const mine = screenTail(mirrorLines, rows);
  const theirs = screenTail(rexText.split("\n"), rows);
  return mine.length === theirs.length && mine.every((line, i) => line === theirs[i]);
}
