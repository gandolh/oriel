import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vitest";
import { countWidthsAsUnicode11 } from "./widths";

/** The cursor's column after a row is written, which is the row's width in cells. */
async function widthOf(text: string, unicode11: boolean): Promise<number> {
  const term = new Terminal({ cols: 40, rows: 3, allowProposedApi: true });
  if (unicode11) countWidthsAsUnicode11(term);
  await new Promise<void>((resolve) => term.write(text, resolve));
  const column = term.buffer.active.cursorX;
  term.dispose();
  return column;
}

describe("the page counts widths as Unicode 11", () => {
  it("makes an emoji two cells, where xterm.js's default makes it one", async () => {
    expect(await widthOf("a😀b", false)).toBe(3);
    expect(await widthOf("a😀b", true)).toBe(4);
  });

  it("keeps CJK at two cells, a combining mark at none, and a check mark at one", async () => {
    expect(await widthOf("日本", true)).toBe(4);
    expect(await widthOf("e\u0301", true)).toBe(1);
    expect(await widthOf("✔", true)).toBe(1);
  });

  it("selects version 11", () => {
    const term = new Terminal({ allowProposedApi: true });
    countWidthsAsUnicode11(term);
    expect(term.unicode.activeVersion).toBe("11");
    term.dispose();
  });
});
