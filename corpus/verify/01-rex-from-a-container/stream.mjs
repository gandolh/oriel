import WebSocket from "ws";
import xtermHeadless from "@xterm/headless";

const { Terminal } = xtermHeadless;
const sock = process.env.REX_SOCKET ?? "/rex/server.sock";
const [label, runsArg = "20", mode = "lines"] = process.argv.slice(2);
const runs = Number(runsArg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function control() {
  const ws = new WebSocket(`ws+unix://${sock}:/api/control`, "rex.control.v1");
  let next = 1;
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    ws.on("open", () =>
      ws.send(
        JSON.stringify({
          type: "hello",
          api_revision: 31,
          client: { kind: "app", platform: "web", name: "oriel-spike", version: "0.0.0" },
        }),
      ),
    );
    ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === "welcome") resolve();
      if (m.type !== "response") return;
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(new Error(JSON.stringify(m.error)));
      else p.resolve(m.payload);
    });
    ws.on("error", reject);
  });
  const call = (method, payload) =>
    new Promise((resolve, reject) => {
      const id = String(next++);
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ type: "request", id, method, payload }));
    });
  return { ws, ready, call };
}

const b64url = (s) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

async function openData(call, session_id, block_id) {
  const { ticket } = await call("data.connect", {
    session_id,
    block_id,
    data_ref_id: "terminal",
    subprotocol: "rex.data.terminal.v1",
  });
  const ws = new WebSocket(`ws+unix://${sock}:/api/data`, "rex.data.terminal.v1");
  ws.binaryType = "nodebuffer";
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  ws.send(Buffer.concat([Buffer.from([1]), b64url(ticket)]));
  const first = await new Promise((resolve) => ws.once("message", resolve));
  if (first[0] === 0x82) return { ws, reject: first[1] };
  return { ws, nonce: first.readBigUInt64LE(24).toString() };
}

const allExtras = Object.fromEntries(
  [
    "charsets",
    "cursor",
    "hyperlink",
    "keyboard",
    "kitty_keyboard",
    "modes",
    "palette",
    "protection",
    "pwd",
    "scrolling_region",
    "style",
    "tabstops",
  ].map((k) => [`extra_${k}`, true]),
);


async function formatAll(call, session_id, block_id, args) {
  const first = await call("com.superlogical.terminal.format", {
    session_id,
    block_id,
    args: { ...args, max_bytes: 983040 },
  });
  let content = first.content;
  let id = first.id;
  let parts = 1;
  while (id !== undefined) {
    const part = await call("com.superlogical.terminal.blob_read", {
      session_id,
      block_id,
      args: { id, offset: Buffer.byteLength(content), max_bytes: 983040 },
    });
    content += part.data;
    parts++;
    id = part.eof ? undefined : part.id;
  }
  return { content, parts };
}

const stripRex1 = (s, nonce) => s.replace(new RegExp(`\\x1b_rex1;${nonce};[^\\x1b]*\\x1b\\\\`, "g"), "");
const numbers = (s) => [...s.matchAll(/line-(\d{6})/g)].map((m) => Number(m[1]));

async function oneRun(call, session_id, block_id, checkSecond) {
  const { ws, nonce, reject } = await openData(call, session_id, block_id);
  if (reject) throw new Error(`first stream rejected: 0x${reject.toString(16)}`);
  const tWelcome = performance.now();
  const marker = Buffer.from(`\x1b_rex1;${nonce};`);
  let pre = Buffer.alloc(0);
  let live = Buffer.alloc(0);
  let snapDone = false;
  let resize = null;
  let liveAtReply = -1;
  const snapEnd = new Promise((resolve) => {
    ws.on("message", (chunk) => {
      if (snapDone) {
        live = Buffer.concat([live, chunk]);
        return;
      }
      pre = Buffer.concat([pre, chunk]);
      const at = pre.indexOf(marker);
      if (at < 0) return;
      const end = pre.indexOf("\x1b\\", at);
      if (end < 0) return;
      resize = JSON.parse(pre.subarray(at + marker.length, end).toString());
      live = pre.subarray(end + 2);
      snapDone = { snapshotBytes: at, ms: performance.now() - tWelcome };
      resolve();
    });
  });
  await snapEnd;
  const tAsk = performance.now();
  const fmt = await formatAll(call, session_id, block_id, { format: "vt", ...allExtras });
  const formatMs = performance.now() - tAsk;
  liveAtReply = live.length;
  let second = null;
  if (checkSecond) {
    const s = await openData(call, session_id, block_id);
    second = s.reject ? `REJECT 0x${s.reject.toString(16).padStart(2, "0")}` : "accepted";
    s.ws.close();
  }
  await sleep(400);
  ws.close();

  const liveText = stripRex1(live.toString("latin1"), nonce);
  const afterText = stripRex1(live.subarray(liveAtReply).toString("latin1"), nonce);
  const nF = Math.max(0, ...numbers(fmt.content));
  const liveNums = numbers(liveText);
  const afterNums = numbers(afterText);
  const result = {
    snapshotBytes: snapDone.snapshotBytes,
    snapMs: Math.round(snapDone.ms),
    formatMs: Math.round(formatMs),
    formatBytes: fmt.content.length,
    formatParts: fmt.parts,
    liveBytesBeforeReply: liveAtReply,
    lastLineInFormat: nF,
    dupA: liveNums.filter((n) => n <= nF).length,
    firstAfterReply: afterNums[0] ?? null,
    second,
  };
  if (afterNums.length) {
    const d = afterNums[0] - nF - 1;
    result.dupB = d < 0 ? -d : 0;
    result.gapB = d > 0 ? d : 0;
  }
  return { result, resize, fmt, live, liveAtReply, nonce };
}

function screenText(term) {
  const b = term.buffer.active;
  const rows = [];
  for (let y = 0; y < term.rows; y++) rows.push((b.getLine(b.viewportY + y)?.translateToString(true) ?? "").trimEnd());
  return rows;
}

async function fidelity(call, session_id, block_id) {
  const { resize, fmt, live, liveAtReply, nonce } = await oneRun(call, session_id, block_id, false);
  const out = {};
  for (const [name, from] of [
    ["A", 0],
    ["B", liveAtReply],
  ]) {
    const term = new Terminal({ cols: resize.cols, rows: resize.rows, scrollback: 2000, allowProposedApi: true });
    await new Promise((r) => term.write(fmt.content, r));
    await new Promise((r) => term.write(stripRex1(live.subarray(from).toString("latin1"), nonce), r));
    const now = await formatAll(call, session_id, block_id, { format: "text" });
    const want = now.content.split("\n").slice(-resize.rows).map((l) => l.trimEnd());
    const got = screenText(term);
    const pad = (a) => [...Array(Math.max(0, resize.rows - a.length)).fill(""), ...a];
    const w = pad(want);
    out[name] = got.filter((l, i) => l !== w[i]).length;
    if (process.env.DEBUG && out[name])
      got.forEach((l, i) => l !== w[i] && console.log(name, i, JSON.stringify(l), "want", JSON.stringify(w[i])));
    term.dispose();
  }
  return { cols: resize.cols, rows: resize.rows, differingRows: out };
}

const c = control();
await c.ready;
const { sessions } = await c.call("session.list");
const s = sessions.find((x) => x.label === label);
if (!s) throw new Error(`no session labelled ${label}`);
const session_id = s.id ?? s.session_id;
const { view } = await c.call("session.attach", { session_id });
const block_id = JSON.stringify(view).match(/block:[0-9a-f-]{36}/)[0];

if (mode === "fidelity") {
  for (let i = 0; i < runs; i++) console.log(JSON.stringify(await fidelity(c.call, session_id, block_id)));
} else {
  const all = [];
  for (let i = 0; i < runs; i++) {
    const { result } = await oneRun(c.call, session_id, block_id, i === 0);
    all.push(result);
    if (i === 0) console.log("first run", JSON.stringify(result));
  }
  const pick = (k) => all.map((r) => r[k] ?? 0);
  const stat = (a) => `min ${Math.min(...a)} median ${a.sort((x, y) => x - y)[a.length >> 1]} max ${Math.max(...a)}`;
  for (const k of ["snapshotBytes", "snapMs", "formatMs", "formatParts", "formatBytes", "liveBytesBeforeReply", "dupA", "dupB", "gapB"])
    console.log(k.padEnd(22), stat(pick(k)));
}
c.ws.close();
