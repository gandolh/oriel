// Step 6: faults. Takes a real snapshot from an oriel-test- session, then decodes it truncated, with one byte
// flipped, and as random bytes, each batch in a child process with a time limit (a hang shows as a kill; the last
// line printed says where). Records a clean error, a trap or a decode, and whether the instance still works, then
// traps an instance on purpose and checks it afterwards. See README.md.
//   faults.ts <wasm>                      capture a snapshot, run every batch
//   faults.ts <wasm> batch <kind> <file>  one batch against a snapshot file (used by the parent)
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileGhostty, Ghostty, GhosttyError } from "./ghostty.ts";

const [wasmPath, mode, kind, file] = process.argv.slice(2);
if (!wasmPath) throw new Error("usage: faults.ts <path to ghostty-vt.wasm>");
const mod = compileGhostty(wasmPath);

type Outcome = "decoded" | `error ${string}` | "TRAP" | `threw ${string}`;

function attempt(g: Ghostty, bytes: Uint8Array): { outcome: Outcome; works: boolean } {
  let outcome: Outcome;
  try {
    const { term } = g.decodeSnapshot(bytes, { maxContinuationBytes: 1 << 20 });
    term.format();
    term.free();
    outcome = "decoded";
  } catch (err) {
    if (err instanceof GhosttyError) outcome = `error ${err.resultName}`;
    else if (err instanceof WebAssembly.RuntimeError) outcome = "TRAP";
    else outcome = `threw ${String(err).slice(0, 80)}`;
  }
  return { outcome, works: stillWorks(g) };
}

// The instance makes a terminal, writes to it and reads it back.
function stillWorks(g: Ghostty): boolean {
  try {
    const t = g.newTerminal(20, 3);
    t.write(Buffer.from("alive"));
    const ok = t.format().toString() === "alive";
    t.free();
    return ok;
  } catch {
    return false;
  }
}

function tally(results: { outcome: Outcome; works: boolean }[]): string {
  const counts = new Map<string, number>();
  for (const r of results) counts.set(r.outcome, (counts.get(r.outcome) ?? 0) + 1);
  const broken = results.filter((r) => !r.works).length;
  return `${[...counts].map(([k, v]) => `${v} ${k}`).join(", ")}; instance broken afterwards: ${broken}`;
}

function batch(kindName: string, snapshot: Buffer): void {
  const g = new Ghostty(mod);
  const results: { outcome: Outcome; works: boolean }[] = [];
  const run = (label: string, bytes: Uint8Array): void => {
    process.stderr.write(`trying ${label}\n`);
    const r = attempt(g, bytes);
    results.push(r);
    if (r.outcome === "decoded" && kindName === "flip") console.log(`  ${label}: decoded despite the flip`);
    if (r.outcome !== "decoded" && r.outcome !== "error INVALID_VALUE")
      console.log(`  ${label}: ${r.outcome}, wasm memory now ${(g.memoryBytes() / 2 ** 20).toFixed(1)} MiB`);
    if (r.outcome === "TRAP" || !r.works) console.log(`  ${label}: ${r.outcome}, instance works: ${r.works}`);
  };
  if (kindName === "intact") run("intact", snapshot);
  if (kindName === "truncate") {
    const cuts = new Set([0, 1, 4, 8, 12, 16, 24, 32, 64, snapshot.length - 1, snapshot.length - 2, snapshot.length - 8]);
    for (let i = 1; i < 64; i++) cuts.add(Math.floor((snapshot.length * i) / 64));
    for (const cut of [...cuts].sort((a, b) => a - b)) run(`first ${cut} bytes`, snapshot.subarray(0, cut));
  }
  if (kindName === "flip") {
    const positions = new Set<number>();
    for (let i = 0; i < 128 && i < snapshot.length; i++) positions.add(i);
    for (let i = 0; i < 400; i++) positions.add(Math.floor((snapshot.length * i) / 400));
    for (let i = snapshot.length - 64; i < snapshot.length; i++) positions.add(i);
    for (const at of [...positions].sort((a, b) => a - b)) {
      for (const mask of [0x01, 0x80]) {
        const copy = Buffer.from(snapshot);
        copy[at] = copy[at]! ^ mask;
        run(`byte ${at} ^ 0x${mask.toString(16)}`, copy);
      }
    }
  }
  if (kindName === "random") {
    const header = snapshot.subarray(0, 16);
    for (let i = 0; i < 300; i++) {
      const len = [16, 100, 1000, 10_000, 100_000][i % 5]!;
      const body = randomBytes(len);
      // Half of them keep the real header, so the decoder reads past the magic and the version.
      run(`random ${len}${i % 2 ? " after the header" : ""}`, i % 2 ? Buffer.concat([header, body]) : body);
    }
  }
  console.log(`${kindName}: ${results.length} tries: ${tally(results)}`);
}

// A trap on purpose (a write from an address past the memory), then the same instance is used again.
function trapOnPurpose(snapshot: Buffer): void {
  const g = new Ghostty(mod);
  const term = g.newTerminal(20, 3);
  term.write(Buffer.from("before"));
  let trapped = "no trap";
  try {
    g.x.ghostty_terminal_vt_write!(term.handle, 0xfffffff0, 64);
  } catch (err) {
    trapped = err instanceof WebAssembly.RuntimeError ? `TRAP (${err.message})` : String(err);
  }
  let same = "unreadable";
  try {
    term.write(Buffer.from(" after"));
    same = JSON.stringify(term.format().toString());
  } catch (err) {
    same = String(err);
  }
  const fresh = stillWorks(g);
  const again = attempt(g, snapshot).outcome;
  console.log(`trap on purpose: ${trapped}; the same terminal afterwards reads ${same}; a new terminal works: ${fresh}; the intact snapshot then: ${again}`);
}

if (mode === "batch") {
  const snapshot = readFileSync(file!);
  if (kind === "trap") trapOnPurpose(snapshot);
  else batch(kind!, snapshot);
} else {
  const { attach, control, killSessions, leftover, newSession, openStream, quiet, sleep, type } = await import("./rex.ts");
  const c = await control();
  let snapshot: Buffer;
  try {
    const s = newSession("faults");
    await attach(c, s);
    await sleep(500);
    type(s, String.raw`seq 1 3000; printf '\e[1;31mred\e[0m 日本 é \U0001F642\n'`);
    const watch = await openStream(c, s);
    await watch.snapshot;
    await quiet(watch, 800);
    watch.close();
    const stream = await openStream(c, s);
    snapshot = (await stream.snapshot).bytes;
    stream.close();
  } finally {
    killSessions();
    c.close();
    console.log("oriel-test-18 sessions left:", JSON.stringify(leftover()));
  }
  // The captured snapshot lives in a temporary folder for the children, never in the repo.
  const dir = mkdtempSync(join(tmpdir(), "oriel-18-"));
  const path = join(dir, "snapshot.bin");
  writeFileSync(path, snapshot);
  console.log(`snapshot: ${snapshot.length} bytes`);
  try {
    for (const k of ["intact", "truncate", "flip", "random", "trap"]) {
      const start = performance.now();
      const child = spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, wasmPath, "batch", k, path], {
        encoding: "utf8",
        timeout: 240_000,
        killSignal: "SIGKILL",
      });
      process.stdout.write(child.stdout);
      const lastTry = child.stderr.trimEnd().split("\n").at(-1) ?? "?";
      if (child.signal || child.error) console.log(`${k}: KILLED after ${Math.round(performance.now() - start)} ms (hang); last: ${lastTry}`);
      else if (child.status) console.log(`${k}: exit ${child.status}: ${child.stderr.slice(-400)}`);
      else console.log(`  (${Math.round(performance.now() - start)} ms)`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
