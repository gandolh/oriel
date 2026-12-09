// How long the mirror takes for the costliest sequences, a re-seed and a snapshot. See README.md.
import type { Terminal } from "@xterm/headless";
import { BlockMirror } from "../../../server/src/domain/mirror/block-mirror.ts";

type Size = { cols: number; rows: number };

const sizes: Size[] = process.argv.slice(2).length
  ? process.argv.slice(2).map((arg) => {
      const [cols, rows] = arg.split("x").map(Number);
      return { cols: cols ?? 80, rows: rows ?? 24 };
    })
  : [
      { cols: 80, rows: 24 },
      { cols: 1000, rows: 1000 },
      { cols: 5000, rows: 5000 },
    ];

function screenOfText(size: Size, lines = size.rows): string {
  const row = (y: number) => String.fromCharCode(97 + (y % 26)).repeat(size.cols - 1);
  return Array.from({ length: lines }, (_, y) => row(y)).join("\r\n");
}

async function measure(label: string, run: () => Promise<unknown>): Promise<void> {
  let last = performance.now();
  let blocked = 0;
  let ticking = true;
  const tick = (): void => {
    const now = performance.now();
    blocked = Math.max(blocked, now - last);
    last = now;
    if (ticking) setImmediate(tick);
  };
  setImmediate(tick);
  const start = performance.now();
  await run();
  const total = performance.now() - start;
  await new Promise((resolve) => setImmediate(resolve));
  ticking = false;
  const memory = Math.round(process.memoryUsage().rss / 1024 / 1024);
  console.log(
    `  ${label.padEnd(44)} ${total.toFixed(0).padStart(7)} ms  blocked ${blocked.toFixed(0).padStart(6)} ms  rss ${memory} MiB`,
  );
}

async function sizeRun(size: Size): Promise<void> {
  console.log(`${size.cols}x${size.rows} (scrollback 5000)`);
  const redraw = screenOfText(size);
  const mirror = new BlockMirror({ format: { vt: async () => redraw, text: async () => "" }, quietMs: 3_600_000 });
  await measure("seed: fresh terminal + a full-screen redraw", async () => {
    const live = new Promise<void>((resolve) => mirror.onState((state) => state === "live" && resolve()));
    mirror.open({ type: "resize", cols: size.cols, rows: size.rows });
    await live;
  });
  const term = (mirror as unknown as { emulator: { term: Terminal } }).emulator.term;
  const feed = (data: string) => async () => {
    mirror.bytes(Buffer.from(data, "utf8"));
    await new Promise<void>((resolve) => term.write("", resolve));
  };
  const cells = size.cols * size.rows;
  await measure("DECALN (ESC # 8)", feed("\x1b#8"));
  await measure("REP 65535, the bound's ceiling", feed(`\x1b[Hx\x1b[65535b`));
  await measure(`REP ${cells - 1} (full screen, refused)`, feed(`\x1b[Hx\x1b[${cells - 1}b`));
  await measure("ED 2 (erase the screen)", feed("\x1b#8\x1b[2J"));
  await measure("ED 3 (erase the scrollback)", feed("\x1b[3J"));
  await measure(
    "EL 2 on every row",
    feed(Array.from({ length: size.rows }, (_, y) => `\x1b[${y + 1};1H\x1b[2K`).join("")),
  );
  await measure("SU by the row count (scroll the screen away)", feed(`\x1b#8\x1b[${size.rows}S`));
  await measure("a full screen of text", feed(`\x1b[H${redraw}`));
  await measure("snapshot of the screen", () => mirror.snapshot());
  if (size.cols <= 1000) {
    await measure("5,000 lines of text into the scrollback", feed(`\r\n${screenOfText(size, 5000 + size.rows)}`));
    await measure("snapshot with the scrollback full", async () => {
      const snapshot = await mirror.snapshot();
      console.log(`    (snapshot length ${(snapshot?.data.length ?? 0).toLocaleString("en")} characters)`);
    });
  }
  mirror.dispose();
}

for (const size of sizes) await sizeRun(size);
