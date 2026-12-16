// Step 2: decode Rex's snapshot with libghostty and compare the decoded terminal with Rex's text format, every row
// of history and screen. Cases: shell, vi, seq300k, 250x60, 1000x1000 (default: all). See README.md.
import { compileGhostty, Ghostty, type Terminal } from "./ghostty.ts";
import {
  attach,
  control,
  diffRows,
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
  type as typeText,
} from "./rex.ts";

const [wasmPath, ...caseArgs] = process.argv.slice(2);
if (!wasmPath) throw new Error("usage: decode.ts <path to ghostty-vt.wasm> [case...]");
const mod = compileGhostty(wasmPath);
const all = ["shell", "vi", "seq300k", "250x60", "1000x1000"];
const cases = caseArgs.length ? caseArgs : all;

// Opens a stream and waits for the terminal to go quiet, so the measured snapshot holds the finished work.
async function settle(c: Control, s: Session, quietMs = 1000): Promise<void> {
  const watch = await openStream(c, s);
  await watch.snapshot;
  await quiet(watch, quietMs);
  watch.close();
}

export async function decodeOnce(c: Control, s: Session): Promise<{ g: Ghostty; term: Terminal; report: Record<string, unknown> }> {
  const stream = await openStream(c, s);
  const { bytes, resize, welcomeToEndMs } = await stream.snapshot;
  stream.close();
  const g = new Ghostty(mod);
  const memoryBefore = g.memoryBytes();
  const decoded = g.decodeSnapshot(bytes, { maxContinuationBytes: 1 << 20, retainContinuation: true });
  const term = decoded.term;
  const continuation = term.continuation();
  const state = term.state();
  const want = await formatText(c, s);
  const got = term.format().toString();
  const report = {
    magic: bytes.subarray(0, 8).toString("latin1"),
    snapshotBytes: bytes.length,
    sourceOffset: decoded.sourceOffset,
    endsAtMarker: decoded.sourceOffset === bytes.length,
    streamMs: Math.round(welcomeToEndMs),
    decodeMs: Number(decoded.ms.toFixed(1)),
    resize: `${(resize as { cols: number }).cols}x${(resize as { rows: number }).rows}`,
    terminal: `${state.cols}x${state.rows}`,
    alternate: state.alternate,
    historyRows: state.scrollbackRows,
    continuationBytes: continuation === null ? "unavailable" : continuation.length,
    ground: state.ground,
    scrollbackLimit: { bytes: term.getSize("SCROLLBACK_MAX_BYTES"), lines: term.getSize("SCROLLBACK_MAX_LINES") },
    wasmMemory: `${(memoryBefore / 2 ** 20).toFixed(1)} -> ${(g.memoryBytes() / 2 ** 20).toFixed(1)} MiB`,
    textRows: diffRows(want, got),
  };
  return { g, term, report };
}

async function runCase(c: Control, name: string): Promise<void> {
  const s = newSession(name);
  await attach(c, s);
  await sleep(500);
  if (name === "shell") {
    typeText(s, String.raw`printf '\e[1;31mred\e[0m \e[38;5;208;48;5;19morange on blue\e[0m \e[4munder\e[0m 日本 é \U0001F642 end\n'`);
  } else if (name === "vi") {
    typeText(s, "seq 1 40");
    await sleep(300);
    typeText(s, "vi -u NONE -N -n");
    await sleep(800);
    typeText(s, "ihello from vi 日本", false);
    await sleep(200);
    typeText(s, "\x1b", false);
  } else if (name === "seq300k") {
    typeText(s, "seq 1 300000");
  } else {
    const [cols, rows] = name.split("x").map(Number) as [number, number];
    await resizeBlock(c, s, cols, rows);
    await sleep(300);
    typeText(s, String.raw`seq 1 3000; printf '\e[1;32m%s\e[0m\n' "$(printf 'w%.0s' $(seq 1 600))"`);
  }
  await settle(c, s);
  const { g, term, report } = await decodeOnce(c, s);
  console.log(name, JSON.stringify(report));
  if (name === "vi") {
    // The main screen behind vi: follow the stream while vi quits, then compare again.
    const stream = await openStream(c, s);
    const { bytes } = await stream.snapshot;
    const followed = g.decodeSnapshot(bytes, { maxContinuationBytes: 1 << 20, retainContinuation: true }).term;
    followed.setSize("CONTINUATION_MAX_BYTES", 0);
    stream.onItem((item) => {
      if (item.kind === "bytes") followed.write(item.data);
      else if (item.message.type === "resize") followed.resize(item.message.cols, item.message.rows);
    });
    typeText(s, ":q!");
    await sleep(300);
    await quiet(stream, 500);
    const st = followed.state();
    console.log(
      "vi after :q!",
      JSON.stringify({ alternate: st.alternate, textRows: diffRows(await formatText(c, s), followed.format().toString()) }),
    );
    stream.close();
  }
  term.free();
}

const c = await control();
try {
  for (const name of cases) await runCase(c, name);
} finally {
  killSessions();
  c.close();
  console.log("oriel-test-18 sessions left:", JSON.stringify(leftover()));
}
