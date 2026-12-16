// Step 3: follow the stream. Decode the snapshot, then write every program byte into the terminal and apply each
// resize, with no redraw at all, and compare with Rex's text once output is quiet. Cases: lines, flood, vi, resize,
// continuation (no Rex). Usage: follow.ts <wasm> [case] [runs] [history lines]. See README.md.
import { compileGhostty, Ghostty, type Terminal } from "./ghostty.ts";
import {
  attach,
  control,
  formatText,
  killSessions,
  leftover,
  newSession,
  openStream,
  quiet,
  resizeBlock,
  type Control,
  type Session,
  sleep,
  type Stream,
  type as typeText,
} from "./rex.ts";

const [wasmPath, which = "lines", runsArg = "20", linesArg] = process.argv.slice(2);
if (!wasmPath) throw new Error("usage: follow.ts <path to ghostty-vt.wasm> [lines|flood|vi|resize|continuation] [runs] [history lines]");
// With a history limit, the snapshot is decoded in stages and the history kept to that many lines.
const limits = linesArg ? { lines: Number(linesArg), bytes: Infinity } : undefined;
const mod = compileGhostty(wasmPath);
const runs = Number(runsArg);

type Follower = { term: Terminal; g: Ghostty; stats: () => Record<string, number> };

// Decodes the stream's snapshot and follows the rest; the continuation is already in the decoded parser.
async function follow(stream: Stream): Promise<Follower & { snapshot: Record<string, unknown> }> {
  const { bytes } = await stream.snapshot;
  const g = new Ghostty(mod);
  const decoded = g.decodeSnapshot(bytes, { maxContinuationBytes: 1 << 20, retainContinuation: true, limits });
  const term = decoded.term;
  const continuation = term.continuation()?.length ?? -1;
  term.setSize("CONTINUATION_MAX_BYTES", 0);
  let written = 0;
  let writes = 0;
  let writeMs = 0;
  let longest = 0;
  let resizes = 0;
  stream.onItem((item) => {
    if (item.kind === "message") {
      if (item.message.type === "resize") {
        term.resize(item.message.cols, item.message.rows);
        resizes++;
      }
      return;
    }
    const t = performance.now();
    term.write(item.data);
    const ms = performance.now() - t;
    writeMs += ms;
    longest = Math.max(longest, ms);
    written += item.data.length;
    writes++;
  });
  return {
    g,
    term,
    snapshot: { bytes: bytes.length, decodeMs: Number(decoded.ms.toFixed(1)), continuation },
    stats: () => ({
      writtenKiB: Math.round(written / 1024),
      writes,
      writeMs: Math.round(writeMs),
      longestWriteMs: Number(longest.toFixed(2)),
      mibPerS: writeMs ? Number((written / 2 ** 20 / (writeMs / 1000)).toFixed(0)) : 0,
      resizes,
      wasmMiB: Number((g.memoryBytes() / 2 ** 20).toFixed(1)),
    }),
  };
}

// Both texts aligned at their last row: the screen is the last rows, the history everything above. Ghostty prunes
// history a page at a time, so one side may keep more of it; only the rows both hold are compared.
function compareScreens(want: string, got: string, rows: number): Record<string, unknown> {
  const a = want.split("\n").map((l) => l.trimEnd());
  const b = got.split("\n").map((l) => l.trimEnd());
  while (a.length && a.at(-1) === "") a.pop();
  while (b.length && b.at(-1) === "") b.pop();
  let screen = 0;
  let shared = 0;
  const first: string[] = [];
  for (let i = 1; i <= Math.min(a.length, b.length); i++) {
    if (a.at(-i) === b.at(-i)) continue;
    if (i <= rows) screen++;
    else shared++;
    if (first.length < 3) first.push(`row -${i}: rex ${JSON.stringify(a.at(-i)?.slice(0, 50))} ghostty ${JSON.stringify(b.at(-i)?.slice(0, 50))}`);
  }
  return { screenRowsDiffering: screen, historyRowsDiffering: shared, rows: `${a.length} rex, ${b.length} ghostty`, first };
}

async function run(c: Control, s: Session, start: () => Promise<void>, middle?: () => Promise<void>): Promise<Record<string, unknown>> {
  await start();
  const stream = await openStream(c, s);
  const f = await follow(stream);
  if (middle) await middle();
  const wasQuiet = await quiet(stream, 700);
  const st = f.term.state();
  const result = {
    quiet: wasQuiet,
    snapshot: f.snapshot,
    ...f.stats(),
    processingError: st.processingError,
    ...compareScreens(await formatText(c, s), f.term.format().toString(), st.rows),
  };
  stream.close();
  f.term.free();
  return result;
}

function summary(results: Record<string, unknown>[]): void {
  const pick = (k: string): number[] => results.map((r) => Number((r[k] as number) ?? 0));
  const stat = (a: number[]): string => {
    const s = [...a].sort((x, y) => x - y);
    return `min ${s[0]} median ${s[s.length >> 1]} max ${s.at(-1)}`;
  };
  console.log(`runs ${results.length}, runs with any screen row differing: ${results.filter((r) => r.screenRowsDiffering !== 0).length}, with any history row both hold differing: ${results.filter((r) => r.historyRowsDiffering !== 0).length}`);
  for (const k of ["screenRowsDiffering", "historyRowsDiffering", "writtenKiB", "longestWriteMs", "mibPerS", "wasmMiB"]) console.log(`  ${k.padEnd(20)} ${stat(pick(k))}`);
  const snaps = results.map((r) => r.snapshot as { bytes: number; decodeMs: number; continuation: number });
  console.log(`  snapshot bytes       ${stat(snaps.map((x) => x.bytes))}`);
  console.log(`  decode ms            ${stat(snaps.map((x) => x.decodeMs))}`);
  console.log(`  continuation bytes   ${stat(snaps.map((x) => x.continuation))}`);
}

// No Rex: a snapshot taken in the middle of an escape sequence, decoded, then the rest of the sequence written.
function continuation(): void {
  const g = new Ghostty(mod);
  const source = g.newTerminal(20, 3);
  source.setSize("CONTINUATION_MAX_BYTES", 1 << 20);
  source.write(Buffer.from("plain \x1b[3"));
  const snap = source.encodeSnapshot();
  const decoded = g.decodeSnapshot(snap, { maxContinuationBytes: 1 << 20, retainContinuation: true }).term;
  const kept = decoded.continuation();
  decoded.setSize("CONTINUATION_MAX_BYTES", 0);
  decoded.write(Buffer.from("1mX"));
  const vt = decoded.format({ emit: "vt", extras: 0, trim: true }).toString();
  const red = /\x1b\[(?:0m)?\x1b\[38;5;1mX|\x1b\[31mX/.test(vt);
  console.log(`continuation: kept ${JSON.stringify(kept ? Buffer.from(kept).toString("latin1") : null)}, X written after it is red: ${red} (${JSON.stringify(vt)})`);
  try {
    g.decodeSnapshot(snap, { maxContinuationBytes: 0 });
    console.log("with a maximum continuation of 0: decoded");
  } catch (err) {
    console.log(`with a maximum continuation of 0: refused, ${String(err)}`);
  }
}

if (which === "continuation") {
  try {
    continuation();
  } catch (err) {
    console.log("continuation:", String(err));
  }
} else {
  const c = await control();
  const results: Record<string, unknown>[] = [];
  try {
    const s = newSession(which);
    await attach(c, s);
    await sleep(500);
    for (let i = 0; i < runs; i++) {
      let r: Record<string, unknown>;
      if (which === "lines") {
        // Steady numbered lines for about 2 s; the stream opens half a second in.
        r = await run(c, s, async () => {
          typeText(s, String.raw`for i in $(seq 1 400); do printf 'line-%06d\n' $i; sleep 0.005; done`);
          await sleep(500);
        });
      } else if (which === "flood") {
        r = await run(c, s, async () => {
          typeText(s, "seq 1 3000000");
          await sleep(300);
        });
      } else if (which === "vi") {
        r = await run(
          c,
          s,
          async () => {
            typeText(s, "seq 1 50");
            await sleep(300);
          },
          async () => {
            typeText(s, "vi -u NONE -N -n");
            await sleep(600);
            typeText(s, `i${"text in vi ".repeat(20)}`, false);
            typeText(s, "\x1b", false);
            typeText(s, ":r !seq 1 100");
            await sleep(400);
            typeText(s, "gg", false);
            await sleep(400);
            typeText(s, ":q!");
          },
        );
      } else {
        // A resize while output flows: Rex reflows its terminal and sends a resize in the stream.
        r = await run(
          c,
          s,
          async () => {
            typeText(s, String.raw`for i in $(seq 1 300); do printf 'wrapped-%06d %s\n' $i "$(printf 'x%.0s' $(seq 1 $((i % 120))))"; sleep 0.005; done`);
            await sleep(400);
          },
          async () => {
            await resizeBlock(c, s, 120, 40);
            await sleep(500);
            await resizeBlock(c, s, 70 + (i % 3) * 10, 20);
          },
        );
      }
      results.push(r);
      console.log(`${which} ${i + 1}`, JSON.stringify(r));
    }
    summary(results);
  } finally {
    killSessions();
    c.close();
    console.log("oriel-test-18 sessions left:", JSON.stringify(leftover()));
  }
}
