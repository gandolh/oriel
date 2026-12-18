// What the server's own mirror costs, through BlockMirror and the server's binding: opening on a snapshot whose
// history is full, writing a burst of output, and snapshot() for a viewer, with the primary screen up and with the
// alternate screen up (the primary then comes from a copy). No Rex. See README.md.
//   cost.ts <size...>     e.g. cost.ts 80x24 250x60 1000x1000
import { BlockMirror, HISTORY_LINES } from "../../../server/src/domain/mirror/block-mirror.ts";
import { Ghostty, NO_LIMIT } from "../../../server/src/domain/mirror/ghostty/binding.ts";
import { loadVendoredGhostty } from "../../../server/src/domain/mirror/ghostty/vendored.ts";

const sizes = process.argv.slice(2);
if (sizes.length === 0) throw new Error("usage: cost.ts <cols>x<rows> [...]");
const ghostty = loadVendoredGhostty();
const RUNS = 5;

function text(cols: number, lines: number): string {
  const row = (y: number): string => `\x1b[3${y % 8}m${String(y).padStart(6)} ${"x".repeat(Math.max(0, cols - 8))}\x1b[m`;
  return Array.from({ length: lines }, (_, y) => row(y)).join("\r\n");
}

// A snapshot of a terminal of this size with its history full, encoded the way Rex encodes one.
function fullSnapshot(cols: number, rows: number): Buffer {
  const source = new Ghostty(ghostty.module).newTerminal(cols, rows);
  source.setSize("SCROLLBACK_MAX_BYTES", NO_LIMIT);
  source.setSize("SCROLLBACK_MAX_LINES", HISTORY_LINES);
  source.write(Buffer.from(text(cols, HISTORY_LINES + rows)));
  return source.encodeSnapshot();
}

function time(run: () => unknown): { ms: number; out: unknown } {
  const start = performance.now();
  const out = run();
  return { ms: performance.now() - start, out };
}

// The slowest and the median of RUNS runs, since the event loop is blocked for every one of them.
function report(label: string, samples: number[], note = ""): void {
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const worst = sorted.at(-1) ?? 0;
  console.log(`  ${label.padEnd(44)} median ${median.toFixed(1).padStart(7)} ms  worst ${worst.toFixed(1).padStart(7)} ms  ${note}`);
}

for (const arg of sizes) {
  const [cols = 80, rows = 24] = arg.split("x").map(Number);
  const snapshot = fullSnapshot(cols, rows);
  console.log(`${cols}x${rows}, ${HISTORY_LINES.toLocaleString("en")} lines of history, snapshot ${snapshot.length.toLocaleString("en")} bytes`);
  const open: number[] = [];
  const burst: number[] = [];
  const primary: number[] = [];
  const alternate: number[] = [];
  let bytes = 0;
  let alternateBytes = 0;
  for (let run = 0; run < RUNS; run += 1) {
    const mirror = new BlockMirror({
      ghostty,
      format: { vt: () => Promise.reject(new Error("no Rex here")) },
      restart: () => {
        throw new Error("the stream started over");
      },
    });
    open.push(time(() => mirror.open({ type: "resize", cols, rows }, snapshot)).ms);
    if (mirror.getState() !== "live") throw new Error(`the mirror is ${mirror.getState()}, not live`);
    const output = Buffer.from(`\r\n${text(cols, rows * 4)}`);
    burst.push(time(() => mirror.bytes(output)).ms);
    const taken = time(() => mirror.snapshot());
    primary.push(taken.ms);
    bytes = (taken.out as { data: string }).data.length;
    mirror.bytes(Buffer.from(`\x1b[?1049h\x1b[H${text(cols, rows)}`));
    const up = time(() => mirror.snapshot());
    alternate.push(up.ms);
    alternateBytes = (up.out as { data: string }).data.length;
    mirror.dispose();
  }
  report("open: decode the snapshot (staged)", open);
  report(`write ${rows * 4} rows of output`, burst);
  report("snapshot(), primary screen", primary, `${bytes.toLocaleString("en")} characters`);
  report("snapshot(), alternate screen up", alternate, `${alternateBytes.toLocaleString("en")} characters`);
}
