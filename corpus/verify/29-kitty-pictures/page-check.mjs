// Steps 1, 3 and 4 in Chromium against the test container: today's page on brief 19's picture program, then each
// candidate fed by the same block's viewer socket, then pictures of 1 MB and 5 MB of base64. Every candidate page is
// served under the container's own origin by Playwright (page.route), so the socket carries the key the page stored
// at sign-in and passes the Origin check. `pass` lines are the mechanics; `seen` lines are the observations, and the
// check passes whatever a candidate draws. See README.md beside it.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync, inflateSync } from "node:zlib";
import { MARKERS, sequences } from "../19-terminal-features/picture.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "7691" },
    bundles: { type: "string" },
    wasm: { type: "string" },
    "wterm-wasm": { type: "string" },
    shots: { type: "string" },
    only: { type: "string", default: "baseline,wterm,ghostty-web,own,xterm-layer,limits" },
  },
});
if (!values.bundles || !values.wasm || !values["wterm-wasm"]) {
  throw new Error("usage: page-check.mjs --bundles <bundle.mjs's folder> --wasm <Kitty build> --wterm-wasm <@wterm/ghostty's wasm> [--shots <folder>] [--only ...]");
}
const only = new Set(values.only.split(","));
const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const repo = here("../../../");
const tag = randomBytes(3).toString("hex");
const label = `oriel-test-29-${tag}`;
const folder = mkdtempSync(join(tmpdir(), "oriel-29-"));
const origin = `http://oriel.localhost:${values.port}`;
const results = [];

function step(name, ok, detail = "") {
  results.push(ok);
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
}
const seen = (name, detail) => console.log(`seen  ${name}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function rex(...args) {
  return execFileSync("rex", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
const rexSessions = () => JSON.parse(rex("ls", "--json")).sessions.map((s) => s.session_id ?? s.id).sort();
function rexRun(command) {
  rex("send", "-s", label, command);
  rex("send-key", "-s", label, "enter");
}

async function until(what, check, timeoutMs = 15_000, everyMs = 40) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(everyMs);
  }
}

async function waitFile(path, timeoutMs = 30_000) {
  await until(path, () => existsSync(path), timeoutMs, 100);
  await sleep(200);
  return JSON.parse(readFileSync(path, "utf8"));
}

// Each marker's row counted from IMG-T, on any screen's rows.
function markers(rows) {
  const top = rows.lastIndexOf("IMG-T");
  return {
    top,
    offsets: Object.fromEntries(MARKERS.map((m) => [m, top < 0 ? null : rows.indexOf(m, top) - top])),
  };
}

// Each run prints a row of its own (`clear; echo RUN-n; ...`) and is read only once that row and the given marker
// below it are on the page: the previous run's markers stay on screen until the shell's `clear` arrives.
let runs = 0;
const runTag = () => `RUN-${tag}-${++runs}`;
function tagged(rows, run, marker) {
  const at = rows.indexOf(run);
  return at >= 0 && rows.indexOf(marker, at) > at;
}
const rexRows = () => rex("capture", "-s", label).split("\n").map((row) => row.trimEnd());

// Distinct colours in a PNG screenshot (8-bit RGB or RGBA, not interlaced): brief 19's picture is noise, so the
// cells it covers hold hundreds of colours where text has a handful.
function distinctColours(png) {
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 4;
  const idat = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    const type = png.toString("latin1", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = body[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(body);
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const add = [0, a, b, (a + b) >> 1, paeth][filter];
      out[y * stride + x] = (v + add) & 0xff;
    }
  }
  const colours = new Set();
  for (let i = 0; i < out.length; i += channels) colours.add((out[i] << 16) | (out[i + 1] << 8) | out[i + 2]);
  return colours.size;
}

// The picture's 8x4 cells, from the row after IMG-T, as a screenshot clip of the grid's rectangle.
async function pictureColours(page, screen, cols, rows, top) {
  const cell = { width: screen.width / cols, height: screen.height / rows };
  const clip = { x: screen.x, y: screen.y + (top + 1) * cell.height, width: cell.width * 8, height: cell.height * 4 };
  return distinctColours(await page.screenshot({ clip }));
}

async function shoot(page, name) {
  if (values.shots) await page.screenshot({ path: join(values.shots, `${name}.png`) });
}

const imageCommand = (run, out) =>
  `clear; echo ${run}; ${process.execPath} ${join(repo, "corpus/verify/19-terminal-features/image.mjs")} ${out}`;
const pictureBytes = (() => {
  const { transmit, place } = sequences();
  return `IMG-T\r\n${transmit.join("")}\r\nAFTER-T\r\nIMG-P\r\n${place}\r\nAFTER-P\r\n`;
})();

// One run of the picture program on a page: rows and pictures as soon as this run's AFTER-U shows (before the
// mirror's re-seed, 300 ms after the output goes quiet), then again 1.5 s later. The early read counts only if no
// snapshot reached the page before it, and the picture's colours only if none came before the screenshot either.
async function pictureRun(page, name, read) {
  const before = (await read.sample()).snapshots;
  const out = join(folder, `${name}.json`);
  const run = runTag();
  rexRun(imageCommand(run, out));
  await until(`AFTER-U on ${name}`, async () => tagged(await read.rows(), run, "AFTER-U"));
  // Two frames for a candidate that draws pictures on its next paint; still well inside the 300 ms.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const first = await read.sample();
  const early = { rows: markers(first.rows).offsets, pictures: first.pictures, snapshots: first.snapshots - before };
  const screen = await read.screen();
  const size = await read.size();
  early.colours = await pictureColours(page, screen, size.cols, size.rows, markers(first.rows).top);
  early.snapshotsAfterClip = (await read.sample()).snapshots - before;
  await shoot(page, `${name}-early`);
  step(
    `${name}: this run's output was read before the re-seed`,
    tagged(first.rows, run, "AFTER-U") && early.snapshots === 0 && early.snapshotsAfterClip === 0,
  );
  const program = await waitFile(out);
  await sleep(1500);
  const last = await read.sample();
  const late = {
    rows: markers(last.rows).offsets,
    pictures: last.pictures,
    snapshots: last.snapshots - before,
    colours: await pictureColours(page, await read.screen(), size.cols, size.rows, markers(last.rows).top),
  };
  await shoot(page, `${name}-late`);
  const want = markers(rexRows()).offsets;
  seen(`${name}, Rex's rows from IMG-T`, want);
  seen(`${name}, at AFTER-U (before the re-seed)`, early);
  seen(`${name}, 1.5 s later`, late);
  step(`${name}: Rex answered each picture`, program.replies.every((r) => r.reply.includes(";OK")));
  return {
    want,
    early,
    late,
    rowsRightEarly: JSON.stringify(early.rows) === JSON.stringify(want),
    rowsRightLate: JSON.stringify(late.rows) === JSON.stringify(want),
  };
}

// Main-thread time Chromium spent between two points (its Performance domain's cumulative task, script, layout and
// style timings), so a candidate that paints in its own animation loop is measured the same as one that doesn't.
async function metrics(cdp) {
  const { metrics: list } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(list.map((m) => [m.name, m.value]));
}
async function cost(page, cdp, cols, rows) {
  await page.evaluate(([c, r]) => window.spike.costPrepare(c, r), [cols, rows]);
  const out = {};
  for (const what of ["text", "picture"]) {
    const a = await metrics(cdp);
    const { write, pictures } = await page.evaluate(([w, bytes]) => window.spike.costWrite(w, bytes), [what, pictureBytes]);
    const b = await metrics(cdp);
    const ms = (key) => Math.round((b[key] - a[key]) * 10000) / 10;
    out[what] = { write: Math.round(write * 10) / 10, task: ms("TaskDuration"), script: ms("ScriptDuration"), layoutAndStyle: Math.round((ms("LayoutDuration") + ms("RecalcStyleDuration")) * 10) / 10, pictures };
  }
  await page.evaluate(() => window.spike.costDispose());
  return out;
}

const contentTypes = { js: "text/javascript", css: "text/css", wasm: "application/wasm", html: "text/html" };
const loaded = new Map();

async function serveSpike(page) {
  await page.route(`${origin}/__spike29/**`, async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/__spike29/", "");
    let body;
    if (path.endsWith(".html")) {
      const name = path.replace(".html", "");
      const css = existsSync(join(values.bundles, name, `${name}.css`)) ? `<link rel="stylesheet" href="/__spike29/${name}/${name}.css">` : "";
      body = Buffer.from(
        `<!doctype html><html><head><meta charset="utf-8"><title>${name}</title>${css}<style>body{margin:0;background:#111;color:#ddd}#term{position:absolute;left:0;top:0}.cost{position:absolute;left:0;top:0}</style></head><body><div id="term"></div><script type="module" src="/__spike29/${name}/${name}.js"></script></body></html>`,
      );
    } else if (path === "ghostty-vt.wasm") body = readFileSync(values.wasm);
    else if (path === "wterm-ghostty-vt.wasm") body = readFileSync(values["wterm-wasm"]);
    else body = readFileSync(join(values.bundles, path));
    loaded.set(path, { raw: body.length, gzip: gzipSync(body, { level: 9 }).length });
    await route.fulfill({ status: 200, body, contentType: contentTypes[path.split(".").pop()] ?? "application/octet-stream" });
  });
}

const CANDIDATES = ["wterm", "ghostty-web", "ghostty-web-next", "own", "xterm-layer"];

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(`no answer within ${ms / 1000} s`)), ms))),
  ]);
}

async function candidateRun(page, cdp, name, at) {
  await serveSpike(page);
  at("opening");
  await page.goto(`${origin}/__spike29/${name}.html#ws=${encodeURIComponent(viewerUrl)}&cols=80&rows=24`);
  await until(`${name} live`, () => page.evaluate(() => window.spike?.status.ready === true), 20_000);
  const read = {
    status: () => page.evaluate(() => ({ ...window.spike.status })),
    rows: () => page.evaluate(() => window.spike.rows()),
    sample: () => page.evaluate(() => window.spike.sample()),
    screen: () => page.evaluate(() => window.spike.screen()),
    size: async () => {
      const [cols, rows] = (await page.evaluate(() => window.spike.status.size)).split("x").map(Number);
      return { cols, rows };
    },
  };
  for (const [cols, rows, viewport] of [
    [80, 24, { width: 1280, height: 800 }],
    [250, 60, { width: 2300, height: 1250 }],
  ]) {
    at(`resizing to ${cols}x${rows}`);
    await page.setViewportSize(viewport);
    await page.evaluate(([c, r]) => window.spike.claim(c, r), [cols, rows]);
    await until(`${name} at ${cols}x${rows}`, () => page.evaluate((want) => window.spike.status.size === want, `${cols}x${rows}`));
    await sleep(800);
    at(`the picture at ${cols}x${rows}`);
    const run = await pictureRun(page, `${name}-${cols}x${rows}`, read);
    seen(`${name} ${cols}x${rows}, rows where Rex has them`, { early: run.rowsRightEarly, late: run.rowsRightLate });
  }
  const status = await read.status();
  step(`${name}: the socket stayed open and the page threw nothing`, status.closed === null && status.errors.length === 0, JSON.stringify({ closed: status.closed, errors: status.errors }));
  for (const [cols, rows] of [
    [80, 24],
    [250, 60],
  ]) {
    at(`the cost at ${cols}x${rows}`);
    seen(`${name} cost ${cols}x${rows} (ms)`, await cost(page, cdp, cols, rows));
  }
  seen(`${name} loaded`, Object.fromEntries(loaded));
}

const env = { ...process.env };
let browser;
let before = null;
let viewerUrl = null;
let context;

try {
  before = rexSessions();
  const link = execFileSync("node", ["scripts/link.mjs", "--test"], { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  // The text of today's page is read from xterm.js's DOM renderer, so this browser has no WebGL. A page Playwright
  // serves has no address of its own, and Chromium's local network access checks would refuse its socket to the
  // container on loopback; Oriel's own page, served by the container, is not affected.
  browser = await chromium.launch({
    args: ["--disable-webgl", "--disable-webgl2", "--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"],
  });
  context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  let page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.log(`console  ${message.text().slice(0, 300)}`);
  });
  page.on("websocket", (socket) => {
    if (socket.url().endsWith("/view")) viewerUrl = socket.url();
  });
  // Today's page: its snapshots, and the block's size from the snapshot and resize messages.
  const frames = { snapshot: 0, size: { cols: 0, rows: 0 } };
  page.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => {
      if (typeof payload !== "string") return;
      const message = JSON.parse(payload);
      if (message.type === "snapshot") frames.snapshot++;
      if (message.type === "snapshot" || message.type === "resize") frames.size = { cols: message.cols, rows: message.rows };
    }),
  );
  await page.goto(link);
  await page.getByRole("heading", { name: "Sessions" }).waitFor();
  await page.getByRole("textbox", { name: "New session" }).fill(label);
  await page.getByRole("button", { name: "Make a session" }).click();
  await page.getByRole("region", { name: `Terminal: ${label}` }).waitFor();
  await until("the viewer socket", () => viewerUrl);
  await until("the shell's prompt", async () => {
    const rows = await page.$$eval(".xterm-rows > div", (r) => r.map((x) => (x.textContent ?? "").replaceAll("\u00a0", " ").trimEnd()));
    return /[$#]$/.test(rows.filter(Boolean).at(-1) ?? "");
  });
  step("an oriel-test- session made from the page", rexSessions().length === before.length + 1);
  rexRun(" unset HISTFILE");

  // Step 1: today's page.
  if (only.has("baseline")) {
    const xtermRows = () =>
      page.$$eval(".xterm-rows > div", (r) => r.map((x) => (x.textContent ?? "").replaceAll("\u00a0", " ").trimEnd()));
    const xtermRead = {
      rows: xtermRows,
      // The snapshot count is kept here, from the socket's frames, so it is read right after the rows.
      sample: async () => {
        const rows = await xtermRows();
        return { rows, pictures: 0, snapshots: frames.snapshot };
      },
      screen: () => page.$eval(".xterm-screen", (e) => JSON.parse(JSON.stringify(e.getBoundingClientRect()))),
      size: async () => frames.size,
    };
    const base = await pictureRun(page, "baseline", xtermRead);
    seen("baseline, rows where Rex has them", { early: base.rowsRightEarly, late: base.rowsRightLate });
  }

  // The page leaves the block, so the candidates are its only viewers.
  await page.goto("about:blank");

  // Step 3: each candidate in a page of its own, at 80x24 and at 250x60, then what a block costs to draw. A
  // candidate whose page stops answering is recorded and its page closed, and the next one runs.
  for (const name of CANDIDATES) {
    if (!only.has(name)) continue;
    loaded.clear();
    const candidate = await context.newPage();
    const candidateCdp = await context.newCDPSession(candidate);
    await candidateCdp.send("Performance.enable");
    candidate.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
    let where = "loading";
    try {
      await withTimeout(candidateRun(candidate, candidateCdp, name, (step) => (where = step)), 150_000);
    } catch (error) {
      seen(`${name} stopped`, `${where}: ${String(error.message ?? error).split("\n")[0]}`);
      await shoot(candidate, `${name}-stopped`).catch(() => {});
    }
    await candidate.close({ runBeforeUnload: false }).catch(() => {});
  }

  // Step 4: pictures of 1 MB and 5 MB of base64 through the viewer socket, to the candidate that draws them.
  if (only.has("limits")) {
    await page.close();
    page = await context.newPage();
    await serveSpike(page);
    await page.goto(`${origin}/__spike29/wterm.html#ws=${encodeURIComponent(viewerUrl)}&cols=80&rows=24`);
    await until("wterm live", () => page.evaluate(() => window.spike?.status.ready === true), 20_000);
    await page.evaluate(() => window.spike.claim(80, 24));
    await sleep(800);
    for (const mb of [1, 5]) {
      const start = await page.evaluate(() => ({ ...window.spike.status }));
      const out = join(folder, `big-${mb}.json`);
      const run = runTag();
      rexRun(`clear; echo ${run}; ${process.execPath} ${here("big.mjs")} ${mb} ${out}`);
      // Read as soon as this run's AFTER-BIG shows, before the program's end and the re-seed 300 ms after it.
      await until(`AFTER-BIG ${mb}`, async () => tagged(await page.evaluate(() => window.spike.rows()), run, "AFTER-BIG"), 60_000, 20);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const early = await page.evaluate(() => ({ ...window.spike.status, pictures: window.spike.pictures() }));
      await shoot(page, `limits-${mb}mb-early`);
      const sent = await waitFile(out, 60_000);
      await sleep(1500);
      const late = await page.evaluate(() => ({ ...window.spike.status, pictures: window.spike.pictures() }));
      seen(`${mb} MB: the program sent`, sent);
      seen(`${mb} MB: the socket carried`, {
        frames: early.frames - start.frames,
        bytes: early.bytes - start.bytes,
        maxFrame: early.maxFrame,
        // picturesEarly describes this run's picture only when no snapshot came before the early read.
        snapshotsBeforeQuiet: early.snapshots - start.snapshots,
        picturesEarly: early.pictures,
        picturesLate: late.pictures,
        snapshotsAfter: late.snapshots - start.snapshots,
        closed: late.closed,
      });
    }
  }
  step("no page threw", errors.length === 0, errors.join("; "));
} finally {
  await browser?.close();
  try {
    rex("kill", label);
  } catch {
    // Already gone, or never made.
  }
  rmSync(folder, { recursive: true, force: true });
}

const after = rexSessions();
step("Rex's session list is as it was", before !== null && JSON.stringify(after) === JSON.stringify(before));
console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
