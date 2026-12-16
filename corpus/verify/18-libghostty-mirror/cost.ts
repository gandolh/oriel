// Step 5: what libghostty costs for the cases corpus/verify/07-viewers/parse-cost.ts measures for the xterm mirror,
// the hostile counts the xterm mirror bounds, and memory per instance. No Rex. Each hostile sequence runs in a child
// process with a time limit, so a hang or a runaway memory shows as a kill, not a stuck run. See README.md.
//   cost.ts <wasm> table <size...>     the timing table (5,000 lines of history allowed); table-cold: no warm-up
//   cost.ts <wasm> hostile <size...>   the hostile counts, one child process each
//   cost.ts <wasm> memory              memory per instance
import { spawnSync } from "node:child_process";
import { compileGhostty, EXTRAS_ALL, Ghostty, type Terminal } from "./ghostty.ts";

const [wasmPath, mode = "table", ...args] = process.argv.slice(2);
if (!wasmPath) throw new Error("usage: cost.ts <path to ghostty-vt.wasm> table|hostile|memory|one [size...]");
const mod = compileGhostty(wasmPath);
const MiB = (n: number): string => `${(n / 2 ** 20).toFixed(1)} MiB`;
type Size = { cols: number; rows: number };
const parse = (arg: string): Size => {
  const [cols, rows] = arg.split("x").map(Number);
  return { cols: cols ?? 80, rows: rows ?? 24 };
};

function screenOfText(size: Size, lines = size.rows): string {
  const row = (y: number): string => String.fromCharCode(97 + (y % 26)).repeat(size.cols - 1);
  return Array.from({ length: lines }, (_, y) => row(y)).join("\r\n");
}

// The time a call took; the event loop is blocked for all of it, since every libghostty call is synchronous.
function measure(g: Ghostty, label: string, run: () => unknown): void {
  const start = performance.now();
  let note = "";
  try {
    const out = run();
    if (typeof out === "string") note = out;
  } catch (err) {
    note = `${err instanceof WebAssembly.RuntimeError ? "TRAP" : "error"}: ${String(err)}`;
  }
  const ms = performance.now() - start;
  console.log(`  ${label.padEnd(46)} ${ms.toFixed(1).padStart(9)} ms  wasm ${MiB(g.memoryBytes()).padStart(10)}  ${note}`);
}

function fresh(g: Ghostty, size: Size): Terminal {
  const term = g.newTerminal(size.cols, size.rows);
  term.setSize("SCROLLBACK_MAX_BYTES", Infinity);
  term.setSize("SCROLLBACK_MAX_LINES", 5000);
  return term;
}

function table(size: Size, warmUp = false): void {
  const g = new Ghostty(mod);
  const log = console.log;
  if (warmUp) console.log = () => undefined;
  console.log(`${size.cols}x${size.rows} (5,000 lines of history allowed)`);
  const redraw = Buffer.from(screenOfText(size));
  let term!: Terminal;
  measure(g, "seed: a fresh terminal and a full-screen redraw", () => {
    term = fresh(g, size);
    term.write(redraw);
  });
  const feed = (data: string) => () => term.write(Buffer.from(data));
  const cells = size.cols * size.rows;
  measure(g, "DECALN (ESC # 8)", feed("\x1b#8"));
  measure(g, "REP 65535", feed("\x1b[Hx\x1b[65535b"));
  measure(g, `REP ${cells - 1} (full screen; not refused here)`, feed(`\x1b[Hx\x1b[${cells - 1}b`));
  measure(g, "ED 2 (erase the screen)", feed("\x1b#8\x1b[2J"));
  measure(g, "ED 3 (erase the scrollback)", feed("\x1b[3J"));
  measure(g, "EL 2 on every row", feed(Array.from({ length: size.rows }, (_, y) => `\x1b[${y + 1};1H\x1b[2K`).join("")));
  measure(g, "SU by the row count (scroll the screen away)", feed(`\x1b#8\x1b[${size.rows}S`));
  measure(g, "a full screen of text", feed(`\x1b[H${redraw.toString()}`));
  measure(g, "the screen written out as VT (all extras)", () => `${term.format({ emit: "vt", extras: EXTRAS_ALL, trim: false, unwrap: true }).length.toLocaleString("en")} bytes`);
  if (size.cols <= 1000) {
    measure(g, "5,000 lines of text into the history", feed(`\r\n${screenOfText(size, 5000 + size.rows)}`));
    measure(g, "the screen and history written out as VT", () => {
      const out = term.format({ emit: "vt", extras: EXTRAS_ALL, trim: false, unwrap: true });
      return `${out.length.toLocaleString("en")} bytes, ${term.state().scrollbackRows} history rows`;
    });
    measure(g, "a snapshot encoded (screen and history)", () => `${term.encodeSnapshot().length.toLocaleString("en")} bytes`);
  }
  console.log(`  memory: ${JSON.stringify(term.memoryUsage())}`);
  term.free();
  console.log = log;
}

const HOSTILE: Record<string, string> = {
  "SU 2147483647": "\x1b#8\x1b[2147483647S",
  "SD 2147483647": "\x1b#8\x1b[2147483647T",
  "IL 2147483647": "\x1b#8\x1b[5H\x1b[2147483647L",
  "DL 2147483647": "\x1b#8\x1b[5H\x1b[2147483647M",
  "CHT 2147483647": "\x1b[H\x1b[2147483647I",
  "CBT 2147483647": "\x1b[1;80H\x1b[2147483647Z",
  "REP 2147483647": "\x1b[Hx\x1b[2147483647b",
  "REP 2147483647 after a million combining marks": `\x1b[Hx${"́".repeat(1_000_000)}\x1b[2147483647b`,
  "a million combining marks on one cell": `\x1b[Hx${"́".repeat(1_000_000)}`,
};

// One hostile sequence in this process: time, trap, whether the terminal still works, and memory.
function one(size: Size, name: string): void {
  const g = new Ghostty(mod);
  const term = fresh(g, size);
  term.write(Buffer.from(screenOfText(size)));
  measure(g, name, () => term.write(Buffer.from(HOSTILE[name]!)));
  try {
    term.write(Buffer.from("\x1b[Hstill alive"));
    const text = term.format().toString();
    const st = term.state();
    console.log(`    after: ${text.includes("still alive") ? "writes and formats" : "BROKEN"}, processing error ${st.processingError}, cursor ${st.cursorX},${st.cursorY}`);
  } catch (err) {
    console.log(`    after: ${String(err)}`);
  }
}

function hostile(size: Size): void {
  console.log(`${size.cols}x${size.rows} hostile counts (each in a child process, killed after 120 s)`);
  for (const name of Object.keys(HOSTILE)) {
    const child = spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, wasmPath!, "one", `${size.cols}x${size.rows}`, name], {
      encoding: "utf8",
      timeout: 120_000,
      killSignal: "SIGKILL",
    });
    if (child.error || child.signal) console.log(`  ${name.padEnd(46)} KILLED after ${child.error ? String(child.error) : child.signal}`);
    else process.stdout.write(child.stdout + (child.status ? `  exit ${child.status}: ${child.stderr.slice(-300)}\n` : ""));
  }
}

function memory(): void {
  let t = performance.now();
  const g = new Ghostty(mod);
  console.log(`an instance alone: ${(performance.now() - t).toFixed(2)} ms, wasm ${MiB(g.memoryBytes())}`);
  for (const size of [
    { cols: 80, rows: 24 },
    { cols: 250, rows: 60 },
    { cols: 1000, rows: 1000 },
  ]) {
    const h = new Ghostty(mod);
    t = performance.now();
    const term = fresh(h, size);
    const made = performance.now() - t;
    const idle = h.memoryBytes();
    term.write(Buffer.from(`\r\n${screenOfText(size, 5000 + size.rows)}`));
    const full = h.memoryBytes();
    const usage = term.memoryUsage();
    term.free();
    console.log(
      `${size.cols}x${size.rows}: terminal made in ${made.toFixed(2)} ms; wasm idle ${MiB(idle)}, with 5,000 lines of history ${MiB(full)} (terminal pages ${MiB(Number(usage.primary_resident_bytes))}), after free ${MiB(h.memoryBytes())}`,
    );
  }
  // Rex's own limit: a terminal made like Rex's (64 MiB of history in bytes, no line limit), filled.
  const r = new Ghostty(mod);
  const term = r.newTerminal(80, 24);
  term.setSize("SCROLLBACK_MAX_BYTES", 64 * 2 ** 20);
  const lines = Array.from({ length: 50_000 }, (_, i) => String(i)).join("\r\n");
  for (let i = 0; i < 6; i++) term.write(Buffer.from(lines));
  console.log(`80x24 with 64 MiB of history allowed and 300,000 short lines written: ${term.state().scrollbackRows} history rows, wasm ${MiB(r.memoryBytes())}`);
}

// V8 compiles the module's functions on first use and again when they run hot; one small pass first, so the table
// shows the steady cost (the compiled code is shared by every instance of the module in a process).
// `table-cold` skips that pass, to show what the first calls in a process cost.
if (mode === "table" || mode === "table-cold") {
  const t = performance.now();
  if (mode === "table") table({ cols: 40, rows: 10 }, true);
  console.log(mode === "table" ? `warm-up pass at 40x10: ${(performance.now() - t).toFixed(0)} ms` : "no warm-up pass");
  for (const arg of args.length ? args : ["80x24", "250x60", "1000x1000"]) table(parse(arg));
}
else if (mode === "hostile") for (const arg of args.length ? args : ["80x24", "1000x1000"]) hostile(parse(arg));
else if (mode === "memory") memory();
else if (mode === "one") one(parse(args[0]!), args[1]!);
