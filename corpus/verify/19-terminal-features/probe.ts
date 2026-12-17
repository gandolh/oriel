// Brief 19's probes against the real Rex: what Rex tells a program (env), a picture through the stream and the
// snapshot that follows it (image), and what a login shell and vi print (shell). See README.md beside it.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileGhostty, Ghostty, Terminal } from "../18-libghostty-mirror/ghostty.ts";
import {
  control,
  formatAll,
  openStream,
  quiet,
  sleep,
  type Control,
  type Session,
  type Stream,
  type StreamItem,
} from "../18-libghostty-mirror/rex.ts";
import { MARKERS, pixels, sequences } from "./picture.mjs";
import { tally, xtermSupport } from "./sequences.ts";
import { spelled } from "./tty.mjs";

const [mode, wasmPath] = process.argv.slice(2);
if (!mode || !["env", "image", "shell"].includes(mode) || (mode === "image" && !wasmPath)) {
  throw new Error("usage: probe.ts env | image <path to ghostty-vt.wasm> | shell");
}

const PREFIX = "oriel-test-19-";
const SHELL = "com.superlogical.terminal.shell";
const rex = (...args: string[]): string => execFileSync("rex", args, { encoding: "utf8" });
const here = (name: string): string => fileURLToPath(new URL(name, import.meta.url));
const made: string[] = [];
const folder = mkdtempSync(join(tmpdir(), "oriel-19-"));

// A session made the way Oriel's page makes one: session.create with one shell block, so the block runs the
// owner's login shell with its startup files, as it would for a session opened from the page.
async function orielSession(c: Control, name: string): Promise<Session> {
  const label = `${PREFIX}${name}-${randomBytes(3).toString("hex")}`;
  made.push(label);
  const created = (await c.call("session.create", {
    label,
    initial_windows: [{ layout: { block: { flavor: SHELL } } }],
  })) as { session_id: string; initial_windows: { block_ids: string[] }[] };
  const s = { label, sessionId: created.session_id, blockId: created.initial_windows[0]!.block_ids[0]! };
  await c.call("session.attach", { session_id: s.sessionId });
  await settled(c, s);
  // Keeps the probes' commands out of the owner's shell history.
  type(s, " unset HISTFILE");
  await sleep(500);
  return s;
}

function type(s: Session, text: string): void {
  if (text) rex("send", "-s", s.label, text);
  rex("send-key", "-s", s.label, "enter");
}

// Types a line, waits for the first byte it causes, then for output to stay quiet for quietMs.
async function typeAndWait(stream: Stream, s: Session, text: string, quietMs = 1000): Promise<void> {
  const before = stream.received();
  type(s, text);
  const end = Date.now() + 10_000;
  while (stream.received() === before && Date.now() < end) await sleep(20);
  await quiet(stream, quietMs);
}

// Waits until the block shows something and its text hasn't changed for 800 ms.
async function settled(c: Control, s: Session, maxMs = 20_000): Promise<string> {
  const end = Date.now() + maxMs;
  let last = "";
  let since = Date.now();
  for (;;) {
    const text = await formatAll(c, s, { format: "text" });
    if (text !== last) {
      last = text;
      since = Date.now();
    } else if (text.trim() && Date.now() - since >= 800) return text;
    if (Date.now() > end) return text;
    await sleep(200);
  }
}

async function waitFile(path: string, maxMs = 30_000): Promise<unknown> {
  const end = Date.now() + maxMs;
  while (!existsSync(path)) {
    if (Date.now() > end) throw new Error(`no ${path} after ${maxMs} ms`);
    await sleep(100);
  }
  await sleep(100);
  return JSON.parse(readFileSync(path, "utf8"));
}

// Collects what a stream carries after its snapshot: program bytes and the types of Rex's own messages.
function collect(stream: Stream): { bytes: () => Buffer; messages: string[]; items: StreamItem[] } {
  const chunks: Buffer[] = [];
  const messages: string[] = [];
  const items: StreamItem[] = [];
  stream.onItem((item) => {
    items.push(item);
    if (item.kind === "bytes") chunks.push(item.data);
    else messages.push(item.message.type);
  });
  return { bytes: () => Buffer.concat(chunks), messages, items };
}

// Each marker's row, counted from the IMG-T row, in a screen's plain text.
function markerRows(text: string): Record<string, number | null> {
  const rows = text.split("\n").map((row) => row.trimEnd());
  const top = rows.lastIndexOf("IMG-T");
  return Object.fromEntries(MARKERS.map((m) => [m, top < 0 ? null : rows.indexOf(m, top) - top]));
}

const shown = (row: string): string =>
  JSON.stringify(row).replace(/[^\x20-\x7e]/gu, (ch) => `\\u{${ch.codePointAt(0)!.toString(16)}}`);

function cleanup(): void {
  for (const label of made.splice(0)) {
    try {
      rex("kill", label);
    } catch (err) {
      console.error(`could not kill ${label}: ${String(err).split("\n")[0]}`);
    }
  }
  rmSync(folder, { recursive: true, force: true });
  const { sessions } = JSON.parse(rex("ls", "--json")) as { sessions: { label: string }[] };
  const left = sessions.map((s) => s.label).filter((l) => l.startsWith(PREFIX));
  console.log(left.length ? `LEFT: ${left.join(", ")}` : `no ${PREFIX} session left`);
}

// Step 1: the variables a program sees and the terminal's replies, for a program Rex starts directly and for one
// started from a login shell in a session made as Oriel makes one.
async function env(c: Control): Promise<void> {
  const direct = `${PREFIX}direct-${randomBytes(3).toString("hex")}`;
  made.push(direct);
  const directOut = join(folder, "direct.json");
  rex("new", direct, "--json", "--keep-open", "--shell", "none", "--", process.execPath, here("query.mjs"), directOut);
  console.log("== started directly by Rex (rex new --shell none)");
  console.log(JSON.stringify(await waitFile(directOut), null, 2));

  const s = await orielSession(c, "env");
  const stream = await openStream(c, s);
  const { resize } = await stream.snapshot;
  stream.close();
  console.log("== the block's resize message (no client has sized it):", JSON.stringify(resize));
  const out = join(folder, "shell.json");
  type(s, `${process.execPath} ${here("query.mjs")} ${out}`);
  console.log("== from the login shell of a session made as Oriel makes one");
  console.log(JSON.stringify(await waitFile(out), null, 2));
}

// Decodes a snapshot in stages with brief 18's binding, reading what the decoder says about Kitty images.
function decodeImages(g: Ghostty, snapshot: Buffer): Record<string, unknown> {
  const ptr = g.alloc(Math.max(1, snapshot.length));
  g.u8().set(snapshot, ptr);
  const out = g.alloc(8);
  const names = Object.entries(g.types.types.GhosttyResult?.values ?? {});
  const resultName = (r: number): string => names.find(([, v]) => v === r)?.[0] ?? String(r);
  const noValue = g.enumValue("GhosttyResult", "NO_VALUE");
  let decoder = 0;
  try {
    g.check("decoder_new_buf", g.x.ghostty_snapshot_decoder_new_buf!(0, g.slotPtr, ptr, snapshot.length));
    decoder = g.takeOpaque();
    const get = <T>(name: string, read: (v: DataView, at: number) => T): T | string => {
      const r = g.x.ghostty_snapshot_decoder_get!(decoder, g.enumValue("GhosttySnapshotDecoderData", name), out);
      return r === 0 ? read(g.view(), out) : resultName(r);
    };
    g.check("decoder_ready", g.x.ghostty_snapshot_decoder_ready!(decoder, g.slotPtr));
    const term = new Terminal(g, g.takeOpaque());
    const atReady = {
      imagesPrimary: get("KITTY_IMAGES_PRIMARY", (v, at) => v.getUint32(at, true)),
      imagesAlternate: get("KITTY_IMAGES_ALTERNATE", (v, at) => v.getUint32(at, true)),
      pendingBytesPrimary: get("KITTY_PENDING_BYTES_PRIMARY", (v, at) => String(v.getBigUint64(at, true))),
    };
    const steps: Record<string, number> = {};
    for (;;) {
      const r = g.x.ghostty_snapshot_decoder_next!(decoder);
      if (r === noValue) break;
      g.check("decoder_next", r);
      const kind = get("PROGRESS_KIND", (v, at) => v.getInt32(at, true));
      const key = kind === 1 ? `image ${String(get("PROGRESS_IMAGE_ID", (v, at) => v.getUint32(at, true)))}` : `kind ${String(kind)}`;
      steps[key] = (steps[key] ?? 0) + 1;
    }
    const sourceOffset = get("SOURCE_OFFSET", (v, at) => v.getUint32(at, true));
    const graphics = g.x.ghostty_terminal_get!(term.handle, g.enumValue("GhosttyTerminalData", "KITTY_GRAPHICS"), out);
    const text = term.format().toString();
    term.free();
    return { atReady, steps, sourceOffset, kittyGraphicsGet: resultName(graphics), markerRows: markerRows(text) };
  } finally {
    if (decoder) g.x.ghostty_snapshot_decoder_free!(decoder);
    g.free(out, 8);
    g.free(ptr, Math.max(1, snapshot.length));
  }
}

// Steps 2 and 4: the picture through the stream, Rex's text and vt for its rows, and the snapshot after it.
async function image(c: Control): Promise<void> {
  const s = await orielSession(c, "image");
  type(s, "clear");
  await settled(c, s);
  const before = await openStream(c, s);
  const beforeSnapshot = await before.snapshot;
  const seen = collect(before);
  const out = join(folder, "image.json");
  type(s, `${process.execPath} ${here("image.mjs")} ${out}`);
  const program = (await waitFile(out)) as { sent: { sequences: number; bytes: number; sha256: string } };
  await quiet(before, 1000);
  before.close();

  console.log("== step 2: what the program sent and Rex answered");
  console.log(JSON.stringify(program, null, 2));
  const stream = seen.bytes();
  const apcs = [...stream.toString("latin1").matchAll(/\x1b_G[^\x1b]*\x1b\\/g)].map((m) => m[0]);
  const joined = Buffer.from(apcs.join(""), "latin1");
  const { createHash } = await import("node:crypto");
  console.log("== on the data stream after the snapshot");
  console.log(
    JSON.stringify({
      programBytes: stream.length,
      rex1Messages: seen.messages,
      apcG: { sequences: apcs.length, bytes: joined.length, sha256: createHash("sha256").update(joined).digest("hex") },
      sameAsSent: joined.length === program.sent.bytes && createHash("sha256").update(joined).digest("hex") === program.sent.sha256,
      placeholders: (stream.toString("utf8").match(/\u{10EEEE}/gu) ?? []).length,
    }),
  );

  const text = await formatAll(c, s, { format: "text" });
  const rows = text.split("\n").map((r) => r.trimEnd());
  const top = rows.lastIndexOf("IMG-T");
  const bottom = rows.indexOf("AFTER-U", top);
  console.log("== format text, IMG-T to AFTER-U; marker rows:", JSON.stringify(markerRows(text)));
  for (const row of rows.slice(top, bottom + 1)) console.log("  ", shown(row));
  const extras = ["charsets", "cursor", "hyperlink", "keyboard", "kitty_keyboard", "modes", "palette", "protection", "pwd", "scrolling_region", "style", "tabstops"];
  const vt = await formatAll(c, s, { format: "vt", ...Object.fromEntries(extras.map((e) => [`extra_${e}`, true])) });
  const from = vt.lastIndexOf("IMG-T");
  const to = vt.indexOf("AFTER-U", from) + "AFTER-U".length;
  console.log(`== format vt (Oriel's extras), IMG-T to AFTER-U; whole vt ${Buffer.byteLength(vt)} bytes, APC G in it: ${(vt.match(/\x1b_G/g) ?? []).length}`);
  console.log("  ", spelled(Buffer.from(vt.slice(from, to))).replace(/[^\x20-\x7e]/gu, (ch) => `\\u{${ch.codePointAt(0)!.toString(16)}}`));

  // Step 4: a fresh stream's snapshot, against the one taken before the picture.
  const after = await openStream(c, s);
  const afterSnapshot = await after.snapshot;
  after.close();
  const rgba = pixels();
  const row10 = rgba.subarray(10 * 64 * 4, 10 * 64 * 4 + 64);
  const rgb = Buffer.from([...rgba.subarray(10 * 64 * 4, 11 * 64 * 4)].filter((_, i) => i % 4 !== 3)).subarray(0, 48);
  const pngData = Buffer.from(sequences().transmit[0]!.slice(-200, -102), "latin1");
  console.log("== step 4: the snapshot");
  console.log(
    JSON.stringify({
      bytesBefore: beforeSnapshot.bytes.length,
      bytesAfter: afterSnapshot.bytes.length,
      rgbaRunFound: afterSnapshot.bytes.includes(row10),
      rgbRunFound: afterSnapshot.bytes.includes(rgb),
      base64RunFound: afterSnapshot.bytes.includes(pngData),
      rgbaRunInBefore: beforeSnapshot.bytes.includes(row10),
    }),
  );
  const g = new Ghostty(compileGhostty(wasmPath!));
  console.log("wasm", g.version(), JSON.stringify(g.buildInfo()));
  console.log("decode before:", JSON.stringify({ ...decodeImages(g, beforeSnapshot.bytes), length: beforeSnapshot.bytes.length }));
  console.log("decode after: ", JSON.stringify({ ...decodeImages(g, afterSnapshot.bytes), length: afterSnapshot.bytes.length }));

  // A libghostty mirror built without Kitty graphics, following the stream from the snapshot before the picture.
  const decoded = g.decodeSnapshot(beforeSnapshot.bytes);
  for (const item of seen.items) {
    if (item.kind === "bytes") decoded.term.write(item.data);
    else if (item.message.type === "resize") decoded.term.resize(Number(item.message.cols), Number(item.message.rows));
  }
  console.log("== marker rows: Rex", JSON.stringify(markerRows(text)), "libghostty following the stream", JSON.stringify(markerRows(decoded.term.format().toString())));
  decoded.term.free();
}

// Step 5: a login shell's prompt, one command, and vi opening and closing a file, tallied by kind.
async function shell(c: Control): Promise<void> {
  const s = await orielSession(c, "shell");
  writeFileSync(join(folder, "file.txt"), "one\ntwo\nthree\n");
  const stream = await openStream(c, s);
  await stream.snapshot;
  const seen = collect(stream);
  await typeAndWait(stream, s, "");
  await typeAndWait(stream, s, `ls ${folder}`);
  await typeAndWait(stream, s, `vi ${join(folder, "file.txt")}`, 2500);
  await typeAndWait(stream, s, ":q", 2500);
  stream.close();
  const x = xtermSupport();
  console.log(`== step 5: ${seen.bytes().length} program bytes; rex1 messages ${JSON.stringify(seen.messages)}; xterm.js ${x.version}`);
  for (const [label, kind] of [...tally(seen.bytes())].sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(`${label.padEnd(36)} ${String(kind.count).padStart(4)}  ${x.handles(kind.key)}`);
  }
}

const c = await control();
try {
  if (mode === "env") await env(c);
  else if (mode === "image") await image(c);
  else await shell(c);
} finally {
  cleanup();
  c.close();
}
