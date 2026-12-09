import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vitest";
import { boundCounts } from "./bounded-counts";

function write(term: Terminal, data: string): Promise<void> {
  return new Promise((resolve) => term.write(data, resolve));
}

function screen(term: Terminal): string[] {
  const buffer = term.buffer.active;
  const lines: string[] = [];
  for (let y = 0; y < term.rows; y += 1) lines.push(buffer.getLine(buffer.baseY + y)?.translateToString(true) ?? "");
  return lines;
}

describe("the page's terminal bounds the counts a program sends", () => {
  it("finishes a scroll by 2,147,483,647 at once, with the screen any count past the rows gives", async () => {
    const term = new Terminal({ cols: 20, rows: 5, allowProposedApi: true });
    boundCounts(term);
    await write(term, "one\r\ntwo\r\nthree");
    const start = performance.now();
    await write(term, "\x1b[2147483647S");
    expect(performance.now() - start).toBeLessThan(1000);
    const reference = new Terminal({ cols: 20, rows: 5, allowProposedApi: true });
    await write(reference, "one\r\ntwo\r\nthree\x1b[5S");
    expect(screen(term)).toEqual(screen(reference));
    term.dispose();
    reference.dispose();
  });

  it("drops a repeat larger than the screen and keeps a small one", async () => {
    const term = new Terminal({ cols: 10, rows: 2, allowProposedApi: true });
    boundCounts(term);
    await write(term, "x\x1b[2147483647b");
    expect(screen(term)[0]).toBe("x");
    await write(term, "\r\ny\x1b[3b");
    expect(screen(term)[1]).toBe("yyyy");
    term.dispose();
  });
});
