// Brief 40's check: a session's windows in the events feed, against a real Rex. See README.md.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { parseArgs } from "node:util";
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
const LIMIT_MS = 1_000;
const SHELL = { block: { flavor: "com.superlogical.terminal.shell" } };
let failed = 0;

function rex(...args) {
  return execFileSync("rex", ["-S", `unix://${rexSocket}`, "--autostart=false", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const call = (method, args) => JSON.parse(rex("api", "call", method, JSON.stringify(args)) || "null");

async function until(what, check, timeoutMs) {
  const end = performance.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Trades a sign-in link's code for the cookie and the key the feed asks for. */
async function signIn() {
  const link = execFileSync("node", ["scripts/link.mjs", "--port", port], {
    cwd: repo,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  const code = link.split("#code=")[1];
  return new Promise((resolve, reject) => {
    const headers = { host, origin, "content-type": "application/json" };
    const req = request({ host: "127.0.0.1", port, path: "/api/session", method: "POST", headers }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        const cookie = res.headers["set-cookie"]?.[0]?.split(";")[0];
        if (res.statusCode === 200 && cookie) resolve({ cookie, key: JSON.parse(body).key });
        else reject(new Error(`sign-in answered ${res.statusCode}`));
      });
    });
    req.on("error", reject);
    req.end(JSON.stringify({ code }));
  });
}

/** The feed as a page holds it: the last whole list with each session's change laid over it. */
function openFeed({ cookie, key }) {
  let sessions = null;
  const socket = new WebSocket(`ws://127.0.0.1:${port}/api/events`, ["oriel.events.v1", `oriel.key.${key}`], {
    headers: { host, origin, cookie },
  });
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    if (message.type === "sessions") sessions = message.sessions;
    if (message.type === "session") sessions = sessions.map((s) => (s.id === message.session.id ? message.session : s));
  });
  return { socket, sessions: () => sessions };
}

function draw(layout) {
  if (!layout) return "empty";
  if (layout.type === "block") return "pane";
  return `(${draw(layout.before)} ${layout.direction === "vertical" ? "/" : "|"}${layout.ratio} ${draw(layout.after)})`;
}

let server;
let feed;
let made = false;
try {
  server = spawn("node", ["server/dist/server.js"], {
    cwd: repo,
    env: { ...process.env, ORIEL_PORT: port },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const credentials = await until("Oriel to answer", () => signIn().catch(() => null), 15_000);
  feed = openFeed(credentials);
  await until("the first list", () => feed.sessions(), 5_000);

  const mine = () => feed.sessions().find((s) => s.label === label);
  /** Makes one change in Rex and times how long until the feed shows it, the call itself included. */
  async function change(name, make, shows) {
    const start = performance.now();
    const answer = make();
    const seen = await until(name, () => mine() && shows(mine(), answer), 5_000).catch(() => false);
    const took = Math.round(performance.now() - start);
    const ok = seen && took <= LIMIT_MS;
    if (!ok) failed += 1;
    const tabs = (mine()?.windows ?? []).map((w) => `${w.active ? "*" : ""}${w.label} ${draw(w.layout)}`);
    console.log(`${ok ? "pass" : "FAIL"}  ${name}: ${seen ? `${took} ms` : "never seen"}  [${tabs.join(", ")}]`);
    if (!seen) throw new Error(`${name} never reached the feed`);
    return answer;
  }

  const session = await change(
    "a session made, with one window",
    () => {
      const answer = call("session.create", { label, initial_windows: [{ window_label: "main", layout: SHELL }] });
      made = true;
      return answer;
    },
    (s) => s.windows.length === 1 && s.windows[0].label === "main" && s.windows[0].active,
  );
  const id = session.session_id;
  const [main] = session.initial_windows;
  // It waits for a line, then gives its terminal a title.
  const titled = `read _; printf '\\033]2;%s\\007' feed-check-title; sleep 60`;
  const logs = await change(
    "a second window made",
    () => JSON.parse(rex("run", "--json", "-s", id, "--", "sh", "-c", titled)),
    (s) => s.windows.length === 2 && s.windows[1].active && !s.windows[0].active,
  );
  const [second] = mine().windows.slice(1);
  if (!JSON.stringify(logs).includes(second.id)) throw new Error("the feed's second window is not the one Rex made");
  await change(
    "its title set",
    () => rex("send", "-s", id, "-b", second.focusedBlockId, "\r"),
    (s) => s.windows[1].title === "feed-check-title",
  );
  await change(
    "the first window chosen",
    () => call("session.focus_window", { session_id: id, window_id: main.window_id }),
    (s) => s.windows[0].active && !s.windows[1].active,
  );
  const split = await change(
    "it is split",
    () =>
      call("session.new_split", {
        session_id: id,
        anchor_id: main.block_ids[0],
        direction: "horizontal",
        side: "after",
        layout: SHELL,
        focus: true,
      }),
    (s, answer) =>
      s.windows[0].layout.type === "split" &&
      s.windows[0].layout.direction === "horizontal" &&
      s.windows[0].layout.after.blockId === answer.block_ids[0] &&
      s.windows[0].focusedBlockId === answer.block_ids[0],
  );
  const [left] = main.block_ids;
  const [right] = split.block_ids;
  await change(
    "its panes resized",
    () =>
      call("session.resize_pane", {
        session_id: id,
        direction: "horizontal",
        before_block_id: left,
        after_block_id: right,
        ratio: 0.3,
      }),
    (s) => s.windows[0].layout.ratio === 0.3,
  );
  await change(
    "the other pane chosen",
    () => call("session.focus_block", { session_id: id, block_id: left }),
    (s) => s.windows[0].focusedBlockId === left,
  );
  await change(
    "one pane closed",
    () => rex("block", "close", "-s", id, right),
    (s) => s.windows[0].layout.type === "block" && s.windows[0].layout.blockId === left,
  );
  await change(
    "the second window renamed",
    () => call("session.set_window_label", { session_id: id, window_id: second.id, label: "logs" }),
    (s) => s.windows[1].label === "logs",
  );
  await change(
    "the second window closed",
    () => call("session.close_window", { session_id: id, window_id: second.id }),
    (s) => s.windows.length === 1 && s.windows[0].id === main.window_id,
  );

  const late = openFeed(await signIn());
  await until("a second feed's first list", () => late.sessions(), 5_000);
  const same = JSON.stringify(late.sessions()) === JSON.stringify(feed.sessions());
  if (!same) failed += 1;
  console.log(`${same ? "pass" : "FAIL"}  a second feed's first list holds the same windows`);
  late.socket.close();
} finally {
  if (made) rex("kill", label);
  feed?.socket.close();
  server?.kill("SIGTERM");
}
if (rex("ls", "--json").includes(label)) throw new Error(`${label} is still there`);
console.log(failed === 0 ? "Every change was in the feed within a second." : `${failed} failed.`);
process.exitCode = failed === 0 ? 0 : 1;
