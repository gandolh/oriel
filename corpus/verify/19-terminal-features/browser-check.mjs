// Brief 19's browser check: what Oriel's page draws where a program shows a Kitty picture, against Rex's own
// screen, in Chromium against the real Rex. See README.md beside it.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { MARKERS } from "./picture.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "7695" },
    "no-build": { type: "boolean", default: false },
    screenshots: { type: "string" },
  },
});
const port = values.port;
const secretFile = process.env.ORIEL_SECRET_FILE?.trim();
if (!secretFile) {
  console.error("Set ORIEL_SECRET_FILE to a temporary file (not your own secret), then run this again.");
  process.exit(2);
}
const repo = new URL("../../../", import.meta.url).pathname;
const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const tag = randomBytes(3).toString("hex");
const live = `oriel-test-19-${tag}-live`;
const later = `oriel-test-19-${tag}-later`;
const folder = mkdtempSync(join(tmpdir(), "oriel-19-page-"));
const results = [];

function step(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) throw new Error(`${name} failed${detail ? `: ${detail}` : ""}`);
}

const seen = (name, detail) => console.log(`seen  ${name}: ${detail}`);

function rex(...args) {
  return execFileSync("rex", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function rexSessions() {
  return JSON.parse(rex("ls", "--json"))
    .sessions.map((session) => session.session_id ?? session.id)
    .sort();
}

function signInLink(env) {
  return execFileSync("node", ["scripts/link.mjs", "--port", port], {
    cwd: repo,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

async function until(what, check, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** The screen's rows as xterm.js's DOM renderer draws them, trailing spaces trimmed. */
function screen(page) {
  return page.$$eval(".xterm-rows > div", (rows) => rows.map((row) => (row.textContent ?? "").trimEnd()));
}

async function lastLineIsPrompt(page) {
  const rows = (await screen(page)).filter((row) => row !== "");
  return rows.length > 0 && /[$#]$/.test(rows.at(-1));
}

// Each marker's row counted from the IMG-T row, the rows between IMG-T and AFTER-U, and the placeholder cells
// (U+10EEEE) in them.
function markers(rows) {
  const top = rows.lastIndexOf("IMG-T");
  const offsets = Object.fromEntries(MARKERS.map((m) => [m, top < 0 ? null : rows.indexOf(m, top) - top]));
  const bottom = top < 0 ? -1 : rows.indexOf("AFTER-U", top);
  const between = top < 0 || bottom < 0 ? [] : rows.slice(top, bottom + 1);
  const placeholders = between.join("\n").match(/\u{10EEEE}/gu)?.length ?? 0;
  return { offsets, placeholders, between };
}

const rexRows = (label) => rex("capture", "-s", label).split("\n").map((row) => row.trimEnd());

async function waitFile(path, timeoutMs = 30_000) {
  await until(path, () => existsSync(path), timeoutMs);
  await new Promise((resolve) => setTimeout(resolve, 200));
  return JSON.parse(readFileSync(path, "utf8"));
}

async function send(page, text) {
  const box = page.getByRole("textbox", { name: "Message to the terminal" });
  await box.fill(text);
  await box.press("Enter");
}

// Counts what the viewer socket carries: snapshots and resizes from the server, resizes from the page.
const frames = { snapshot: 0, resizeFromServer: 0, resizeFromPage: 0 };
function watchFrames(page) {
  const kind = (payload) => {
    if (typeof payload !== "string") return null;
    try {
      return JSON.parse(payload).type;
    } catch {
      return null;
    }
  };
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      const type = kind(payload);
      if (type === "snapshot") frames.snapshot++;
      if (type === "resize") frames.resizeFromServer++;
    });
    socket.on("framesent", ({ payload }) => {
      if (kind(payload) === "resize") frames.resizeFromPage++;
    });
  });
}
function framesSince(start) {
  return JSON.stringify(Object.fromEntries(Object.entries(frames).map(([k, v]) => [k, v - start[k]])));
}

async function shoot(page, name) {
  if (values.screenshots) await page.screenshot({ path: join(values.screenshots, `${name}.png`) });
}

function compare(name, page, label) {
  const want = markers(rexRows(label));
  const got = markers(page);
  seen(`${name}, Rex's rows from IMG-T`, JSON.stringify(want.offsets));
  seen(`${name}, the page's rows from IMG-T`, JSON.stringify(got.offsets));
  seen(
    `${name}, the page between IMG-T and AFTER-U`,
    JSON.stringify(got.between.map((row) => row.replace(/[^\x20-\x7e]/gu, (ch) => `\\u{${ch.codePointAt(0).toString(16)}}`))),
  );
  seen(`${name}, placeholder cells`, `Rex ${want.placeholders}, the page ${got.placeholders}`);
  return JSON.stringify(want.offsets) === JSON.stringify(got.offsets);
}

const env = { ...process.env, ORIEL_PORT: port, ORIEL_HOST: "127.0.0.1", ORIEL_SECRET_FILE: secretFile };
const imageCommand = (out) => `clear; ${process.execPath} ${here("image.mjs")} ${out}`;
let server;
let browser;
let before = null;

try {
  if (!values["no-build"]) execFileSync("npm", ["run", "build"], { cwd: repo, stdio: "inherit" });
  before = rexSessions();
  server = spawn("node", ["server/dist/server.js"], { cwd: repo, env, stdio: ["ignore", "ignore", "inherit"] });
  const link = await until("Oriel to start", () => {
    try {
      return signInLink(env);
    } catch {
      return null;
    }
  });

  // The text is read from xterm.js's DOM renderer, so this browser has no WebGL and the page falls back to it.
  browser = await chromium.launch({ args: ["--disable-webgl", "--disable-webgl2"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  watchFrames(page);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(link);
  await page.getByRole("heading", { name: "Sessions" }).waitFor();
  await page.getByRole("textbox", { name: "New session" }).fill(live);
  await page.getByRole("button", { name: "Make a session" }).click();
  await page.getByRole("region", { name: `Terminal: ${live}` }).waitFor();
  await until("the shell's prompt", () => lastLineIsPrompt(page), 15_000);
  step("makes an oriel-test- session from the page", rexSessions().length === before.length + 1);
  await send(page, " unset HISTFILE");

  // What a program sees once the page has sized the block.
  const queried = await (async () => {
    const out = join(folder, "query.json");
    await send(page, `${process.execPath} ${here("query.mjs")} ${out}`);
    return waitFile(out);
  })();
  for (const reply of queried.replies) seen(`page session, ${reply.name}`, reply.reply);
  seen("page session, environment", JSON.stringify(queried.env));

  // 1. The picture shown while the page watches, the command typed in the terminal: nothing resizes the block.
  let start = { ...frames };
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type(imageCommand(join(folder, "typed.json")));
  await page.keyboard.press("Enter");
  const program = await waitFile(join(folder, "typed.json"));
  step("the program ran and Rex answered each picture", program.replies.every((r) => r.reply.includes(";OK")));
  await until("AFTER-U on the page", async () => (await screen(page)).includes("AFTER-U"));
  await page.waitForTimeout(1500);
  const typed = compare("while watching, typed in the terminal", await screen(page), live);
  seen("while watching, typed in the terminal, viewer messages", framesSince(start));
  await shoot(page, "typed");

  // 2. A resize while the page is off: a trigger for the mirror's quiet re-sync with Rex.
  start = { ...frames };
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.waitForTimeout(2000);
  const sameAfterResize = compare("after a resize", await screen(page), live);
  seen("after a resize, viewer messages", framesSince(start));
  await shoot(page, "resize");

  // 3. The same picture, sent from the message box as one paste.
  start = { ...frames };
  await send(page, imageCommand(join(folder, "box.json")));
  await waitFile(join(folder, "box.json"));
  await until("AFTER-U on the page", async () => (await screen(page)).includes("AFTER-U"));
  await page.waitForTimeout(1500);
  const same = compare("while watching, sent from the box", await screen(page), live);
  seen("while watching, sent from the box, viewer messages", framesSince(start));
  await shoot(page, "box");

  // 4. A second page while the first still holds the block: it gets the server mirror's screen.
  // At the first page's size, so it asks for no resize, which would be a trigger.
  const second = await context.newPage();
  await second.setViewportSize({ width: 1100, height: 760 });
  watchFrames(second);
  await second.goto(`http://oriel.localhost:${port}/`);
  await second.getByRole("button", { name: live }).click();
  await second.getByRole("region", { name: `Terminal: ${live}` }).waitFor();
  await until("AFTER-U on the second page", async () => (await screen(second)).includes("AFTER-U"));
  await second.waitForTimeout(800);
  const sameSecond = compare("a second page, from the mirror", await screen(second), live);
  await shoot(second, "second");
  await second.close();

  // 5. Typed again, then the page reloaded: with no other viewer, the block's stream starts over.
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type(imageCommand(join(folder, "typed2.json")));
  await page.keyboard.press("Enter");
  await waitFile(join(folder, "typed2.json"));
  await page.waitForTimeout(1500);
  start = { ...frames };
  await page.reload();
  await page.getByRole("button", { name: live }).click();
  await page.getByRole("region", { name: `Terminal: ${live}` }).waitFor();
  await until("AFTER-U after the reload", async () => (await screen(page)).includes("AFTER-U"));
  await page.waitForTimeout(800);
  const sameAfterReload = compare("after a reload", await screen(page), live);
  seen("after a reload, viewer messages", framesSince(start));
  await shoot(page, "reload");

  // 6. A session where the picture was shown before any page opened it.
  rex("new", later);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  rex("send", "-s", later, " unset HISTFILE");
  rex("send-key", "-s", later, "enter");
  rex("send", "-s", later, imageCommand(join(folder, "later.json")));
  rex("send-key", "-s", later, "enter");
  await waitFile(join(folder, "later.json"));
  await page.getByRole("button", { name: later }).click({ timeout: 15_000 });
  await page.getByRole("region", { name: `Terminal: ${later}` }).waitFor();
  await until("AFTER-U in the later session", async () => (await screen(page)).includes("AFTER-U"));
  await page.waitForTimeout(2000);
  const sameLater = compare("opened after the picture", await screen(page), later);
  await shoot(page, "later");

  seen(
    "the page's rows match Rex's",
    JSON.stringify({ typed, box: same, second: sameSecond, reload: sameAfterReload, resize: sameAfterResize, later: sameLater }),
  );
  step("the page threw no errors", pageErrors.length === 0, pageErrors.join("; "));
} finally {
  await browser?.close();
  for (const label of [live, later]) {
    try {
      rex("kill", label);
    } catch {
      // Already gone, or never made.
    }
  }
  server?.kill("SIGTERM");
  rmSync(folder, { recursive: true, force: true });
}

const after = rexSessions();
step("Rex's session list is as it was", JSON.stringify(after) === JSON.stringify(before));
console.log(`${results.filter((result) => result.ok).length} of ${results.length} checks passed.`);
