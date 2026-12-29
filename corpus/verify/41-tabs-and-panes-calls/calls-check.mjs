// Brief 41's check: the eight calls for tabs and panes, with a second client on the session. See README.md.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { isDeepStrictEqual, parseArgs } from "node:util";
import WebSocket from "ws";

const { values } = parseArgs({ options: { port: { type: "string", default: "7692" } } });
const { port } = values;
const rexSocket = process.env.REX_SOCKET?.trim();
if (!process.env.ORIEL_SECRET_FILE?.trim() || !rexSocket) {
  console.error("Set ORIEL_SECRET_FILE to a temporary file and REX_SOCKET to the Rex server to test on. See README.md.");
  process.exit(2);
}
const repo = new URL("../../../", import.meta.url).pathname;
const host = `oriel.localhost:${port}`;
const origin = `http://${host}`;
const label = `oriel-test-${randomBytes(4).toString("hex")}`;
const newKey = () => ({ idempotencyKey: randomBytes(16).toString("hex") });
let failed = 0;

function step(name, ok, detail = "") {
  if (!ok) failed += 1;
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
}

async function until(what, check, timeoutMs = 5_000) {
  const end = performance.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function post(path, body, headers) {
  return new Promise((resolve, reject) => {
    const type = body === undefined ? {} : { "content-type": "application/json" };
    const options = { host: "127.0.0.1", port, path, method: "POST", headers: { host, origin, ...type, ...headers } };
    const req = request(options, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () =>
        resolve({ status: res.statusCode, headers: res.headers, body: text === "" ? null : JSON.parse(text) }),
      );
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

/** Trades a sign-in link's code for the cookie and the key. */
async function signIn() {
  const link = execFileSync("node", ["scripts/link.mjs", "--port", port], {
    cwd: repo,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  const answer = await post("/api/session", { code: link.split("#code=")[1] });
  const cookie = answer.headers["set-cookie"]?.[0]?.split(";")[0];
  if (answer.status !== 200 || !cookie) throw new Error(`sign-in answered ${answer.status}`);
  return { cookie, key: answer.body.key };
}

function openSocket({ cookie, key }, path, protocol) {
  return new WebSocket(`ws://127.0.0.1:${port}${path}`, [protocol, `oriel.key.${key}`], {
    headers: { host, origin, cookie },
  });
}

/** The feed as a page holds it: the last whole list with each session's change laid over it. */
function openFeed(credentials) {
  let sessions = null;
  const socket = openSocket(credentials, "/api/events", "oriel.events.v1");
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    if (message.type === "sessions") sessions = message.sessions;
    if (message.type === "session") sessions = sessions.map((s) => (s.id === message.session.id ? message.session : s));
  });
  return { socket, sessions: () => sessions };
}

/** Another client of Rex, as an app beside Oriel is one: it attaches to the session and hears what is chosen there. */
async function openOtherClient() {
  const socket = new WebSocket(`ws+unix://${rexSocket}:/api/control`, "rex.control.v1");
  const waiting = new Map();
  const choices = [];
  let count = 0;
  let welcomed = false;
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    if (message.type === "welcome") welcomed = true;
    if (message.type === "response") waiting.get(message.id)?.(message);
    const event = message.payload?.payload?.event;
    if (message.type === "event" && event?.type === "active_window_changed") choices.push(event);
  });
  await new Promise((resolve, reject) => socket.on("open", resolve).on("error", reject));
  const client = { kind: "app", name: "calls-check", version: "0" };
  socket.send(JSON.stringify({ type: "hello", api_revision: 31, client }));
  await until("Rex's welcome", () => welcomed);
  async function call(method, payload) {
    count += 1;
    const id = String(count);
    const answered = new Promise((resolve) => waiting.set(id, resolve));
    socket.send(JSON.stringify({ type: "request", id, method, payload }));
    const { error, payload: result } = await answered;
    waiting.delete(id);
    if (error) throw new Error(`${method}: ${error.code}: ${error.message}`);
    return result;
  }
  return { socket, call, choices };
}

/** Opens Oriel's viewer on a block, takes its size, and types a sum into its shell. True once the shell answers it. */
async function typeInto(credentials, sessionId, blockId, sum, total) {
  const path = `/api/sessions/${encodeURIComponent(sessionId)}/blocks/${encodeURIComponent(blockId)}/view`;
  const socket = openSocket(credentials, path, "oriel.view.v1");
  let live = false;
  let text = "";
  socket.on("message", (data, isBinary) => {
    if (isBinary) text += data.toString("utf8");
    else if (JSON.parse(data.toString()).type === "snapshot") live = true;
  });
  try {
    await until("the viewer's snapshot", () => live);
    for (const message of [
      { type: "focus", action: "in" },
      { type: "resize", cols: 90, rows: 25, claim: true },
      { type: "input", data: `echo "sum:$((${sum}))"\r` },
    ])
      socket.send(JSON.stringify(message));
    return await until("the shell's answer", () => text.includes(`sum:${total}`));
  } finally {
    socket.close();
  }
}

function draw(layout, names) {
  if (!layout) return "empty";
  if (layout.type === "block") return names.get(layout.blockId) ?? "?";
  const { direction, before, after } = layout;
  return `(${draw(before, names)} ${direction === "vertical" ? "/" : "|"} ${draw(after, names)})`;
}

let server;
let feed;
let other;
let sessionId = null;
let before = [];
const listed = async () => ((await other.call("session.list")).sessions ?? []).map((s) => s.session_id).sort();
try {
  other = await openOtherClient();
  before = await listed();
  server = spawn("node", ["server/dist/server.js"], {
    cwd: repo,
    env: { ...process.env, ORIEL_PORT: port },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const credentials = await until("Oriel to answer", () => signIn().catch(() => null), 15_000);
  const signedIn = { cookie: credentials.cookie, "x-oriel-key": credentials.key };
  feed = openFeed(credentials);
  await until("the first list", () => feed.sessions());

  const names = new Map();
  const windows = () => feed.sessions().find((s) => s.id === sessionId)?.windows ?? [];
  const drawn = () => windows().map((w) => `${w.active ? "*" : ""}${w.label}[${draw(w.layout, names)}]`);
  const call = (path, body) => post(`/api/sessions/${encodeURIComponent(sessionId)}/${path}`, body, signedIn);
  const windowCall = (id, action, body) => call(`windows/${encodeURIComponent(id)}/${action}`, body);
  const blockCall = (id, action, body) => call(`blocks/${encodeURIComponent(id)}/${action}`, body);

  /** Checks a call's status, then waits for the feed to show the session's windows as `expected`. */
  async function reads(name, answer, status, expected) {
    const seen = await until(name, () => isDeepStrictEqual(drawn(), expected)).catch(() => false);
    step(name, answer.status === status && seen, `${answer.status}  ${drawn().join("  ")}`);
  }
  /** What the other client's session shows: its window and that window's focused block. */
  async function shownElsewhere() {
    const view = await other.call("session.view", { session_id: sessionId });
    const active = view.windows.find((w) => w.window_id === view.active_window_id);
    return [view.active_window_id, active?.focused_block_id];
  }

  const session = await post("/api/sessions", { label, ...newKey() }, signedIn);
  sessionId = session.body.id;
  const first = { block: session.body.blockId };
  names.set(first.block, "a");
  await until("the session in the feed", () => windows().length === 1);
  first.window = windows()[0].id;
  await other.call("session.attach", { session_id: sessionId });
  await windowCall(first.window, "rename", { label: "one" });
  const start = await shownElsewhere();
  step("the other client shows the first tab", isDeepStrictEqual(start, [first.window, first.block]));

  const opened = await call("windows", newKey());
  const second = { window: opened.body.windowId, block: opened.body.blockId };
  names.set(second.block, "b");
  const renamed = await windowCall(second.window, "rename", { label: "two" });
  await reads("1 a new tab, 2 renamed", opened, 200, ["*one[a]", "two[b]"]);
  step("the rename is answered", renamed.status === 204);

  const chosen = await windowCall(second.window, "choose");
  step(
    "3 the new tab chosen: its pane is the one to view",
    chosen.status === 200 && isDeepStrictEqual(chosen.body, { windowId: second.window, blockId: second.block }),
  );
  step("a viewer on it types into its shell", await typeInto(credentials, sessionId, second.block, "40+2", 42));
  step("the other client's tab stayed", isDeepStrictEqual(await shownElsewhere(), start));

  const right = await blockCall(second.block, "split-right", newKey());
  names.set(right.body.blockId, "c");
  await reads("4 split to the right", right, 200, ["*one[a]", "two[(b | c)]"]);
  const down = await blockCall(right.body.blockId, "split-down", newKey());
  names.set(down.body.blockId, "d");
  await reads("5 split down", down, 200, ["*one[a]", "two[(b | (c / d))]"]);

  const beside = await blockCall(first.block, "split-right", newKey());
  names.set(beside.body.blockId, "e");
  await reads("a split of the tab the other client shows", beside, 200, ["*one[(a | e)]", "two[(b | (c / d))]"]);
  const pane = await blockCall(beside.body.blockId, "choose");
  step(
    "6 its new pane chosen: that pane is the one to view",
    pane.status === 200 && isDeepStrictEqual(pane.body, { windowId: first.window, blockId: beside.body.blockId }),
  );
  step("a viewer on it types into its shell", await typeInto(credentials, sessionId, beside.body.blockId, "50+5", 55));
  step("the other client's tab and pane stayed", isDeepStrictEqual(await shownElsewhere(), start));

  const closedPane = await blockCall(beside.body.blockId, "close");
  await reads("7 a pane closed", closedPane, 204, ["*one[a]", "two[(b | (c / d))]"]);
  const closedTab = await windowCall(second.window, "close");
  await reads("8 a tab closed", closedTab, 204, ["*one[a]"]);
  step("the other client heard of no choice in all that", other.choices.length === 0);

  const lastTab = await windowCall(first.window, "close");
  const lastPane = await blockCall(first.block, "close");
  step("the last tab's close is refused", lastTab.status === 409 && lastTab.body.code === "last_window");
  step("its only pane's close is refused", lastPane.status === 409 && lastPane.body.code === "last_window");
  const gone = await windowCall(second.window, "rename", { label: "x" });
  step("a tab that is gone is not found", gone.status === 404 && gone.body.code === "not_found");
  await reads("the session is as it was", lastTab, 409, ["*one[a]"]);

  const third = await call("windows", newKey());
  const rexChoice = await openOtherClient();
  await rexChoice.call("session.attach", { session_id: sessionId });
  await rexChoice.call("session.focus_window", { session_id: sessionId, window_id: third.body.windowId });
  rexChoice.socket.close();
  step(
    "in Rex itself a choice is shared: a third client's choice moved the other client's tab",
    isDeepStrictEqual(await shownElsewhere(), [third.body.windowId, third.body.blockId]),
  );
} finally {
  if (sessionId) await other.call("session.destroy", { session_id: sessionId });
  if (other) step("no session is left behind", isDeepStrictEqual(await listed(), before));
  feed?.socket.close();
  other?.socket.close();
  server?.kill("SIGTERM");
}
console.log(failed === 0 ? "All eight calls work, and no other client's tab moved." : `${failed} failed.`);
process.exitCode = failed === 0 ? 0 : 1;
