// Brief 08's browser check: Oriel's page in Chromium against the real Rex. See README.md beside it.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "7695" },
    "no-build": { type: "boolean", default: false },
  },
});
const port = values.port;
const secretFile = process.env.ORIEL_SECRET_FILE?.trim();
if (!secretFile) {
  console.error("Set ORIEL_SECRET_FILE to a temporary file (not your own secret), then run this again.");
  process.exit(2);
}
const repo = new URL("../../../", import.meta.url).pathname;
const label = `oriel-test-${randomBytes(4).toString("hex")}`;
const results = [];

function step(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) throw new Error(`${name} failed${detail ? `: ${detail}` : ""}`);
}

function rex(...args) {
  return execFileSync("rex", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function rexSessions() {
  return JSON.parse(rex("ls", "--json"))
    .sessions.map((session) => session.id)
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

function waitForLine(page, what, test, timeoutMs) {
  return until(what, async () => (await screen(page)).find(test), timeoutMs);
}

async function lastLineIsPrompt(page) {
  const rows = (await screen(page)).filter((row) => row !== "");
  return rows.length > 0 && /[$#]$/.test(rows.at(-1));
}

async function typeLine(page, text) {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

async function sttySize(page) {
  const marker = `size-${randomBytes(3).toString("hex")}`;
  await typeLine(page, `echo ${marker} $(stty size)`);
  const line = await waitForLine(page, "stty size", (row) => new RegExp(`^${marker} \\d+ \\d+$`).test(row));
  const [rows, cols] = line.split(" ").slice(1).map(Number);
  return { rows, cols };
}

async function openSession(page) {
  await page.getByRole("button", { name: label }).click();
  await page.getByRole("region", { name: `Terminal: ${label}` }).waitFor();
  await until("the screen", async () => (await screen(page)).some((row) => row !== ""));
}

const env = { ...process.env, ORIEL_PORT: port, ORIEL_HOST: "127.0.0.1", ORIEL_SECRET_FILE: secretFile };
let server;
let browser;
let secondBrowser;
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
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://oriel.localhost:${port}` });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const dialogs = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });

  await page.goto(link);
  await page.getByRole("heading", { name: "Sessions" }).waitFor();
  step("signs in with a link code", true);

  await page.getByRole("textbox", { name: "New session" }).fill(label);
  await page.getByRole("button", { name: "Make a session" }).click();
  await page.getByRole("region", { name: `Terminal: ${label}` }).waitFor();
  await until("the shell's prompt", () => lastLineIsPrompt(page), 15_000);
  step("makes a session from the page and shows its prompt", rexSessions().length === before.length + 1);
  const current = await page.getByRole("button", { name: label }).getAttribute("aria-current");
  step("lists the session and marks it open", current === "true");

  await typeLine(page, "echo hello");
  await waitForLine(page, "hello", (row) => row === "hello");
  step("types echo hello and sees hello", true);

  await typeLine(page, "sleep 30");
  await page.waitForTimeout(500);
  const interrupted = Date.now();
  await page.keyboard.press("Control+c");
  await typeLine(page, "echo after-interrupt");
  await waitForLine(page, "after-interrupt", (row) => row === "after-interrupt", 5_000);
  step("Ctrl+C with nothing selected interrupts sleep 30", Date.now() - interrupted < 10_000);

  const texts = await screen(page);
  const helloRow = (await page.$$(".xterm-rows > div"))[texts.indexOf("hello")];
  const box = await helloRow.boundingBox();
  await page.mouse.dblclick(box.x + 8, box.y + box.height / 2);
  await page.keyboard.press("Control+c");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  step("Ctrl+C with a selection copies it", copied === "hello", JSON.stringify(copied));
  await page.keyboard.type("echo pasted-");
  await page.keyboard.press("Control+v");
  await page.keyboard.press("Enter");
  await waitForLine(page, "pasted-hello", (row) => row === "pasted-hello");
  step("Ctrl+V pastes it", true);

  const wide = await sttySize(page);
  await page.setViewportSize({ width: 900, height: 560 });
  await page.waitForTimeout(500);
  await page.keyboard.press("Shift");
  const narrow = await sttySize(page);
  const drawnRows = (await screen(page)).length;
  step(
    "the block's size follows the window",
    narrow.cols < wide.cols && narrow.rows < wide.rows && drawnRows === narrow.rows,
    `${wide.cols}x${wide.rows} to ${narrow.cols}x${narrow.rows}, ${drawnRows} rows drawn`,
  );

  await typeLine(page, "clear; echo before-reload");
  await waitForLine(page, "before-reload", (row) => row === "before-reload");
  await until("the prompt", () => lastLineIsPrompt(page));
  const beforeReload = await screen(page);
  await page.reload();
  step("the tab asks before it closes while a terminal is live", dialogs.includes("beforeunload"), dialogs.join(","));
  await openSession(page);
  await until("the same screen", async () => JSON.stringify(await screen(page)) === JSON.stringify(beforeReload));
  step("reloads and shows the same screen", true);

  secondBrowser = await chromium.launch();
  const second = await (await secondBrowser.newContext({ viewport: { width: 900, height: 560 } })).newPage();
  await second.goto(signInLink(env));
  await second.getByRole("button", { name: label }).click();
  await second.getByRole("region", { name: `Terminal: ${label}` }).waitFor();
  const renderer = await until("a renderer", () =>
    second.evaluate(() => {
      if (document.querySelector(".xterm-rows")) return "dom";
      return document.querySelector(".xterm-screen canvas") ? "webgl" : null;
    }),
  );
  await second.keyboard.type("echo from-the-second-page");
  await second.keyboard.press("Enter");
  await waitForLine(page, "from-the-second-page", (row) => row === "from-the-second-page");
  step("a second page draws the block and types into it", true, `renderer: ${renderer}`);
  await secondBrowser.close();
  secondBrowser = undefined;

  rex("kill", label);
  await page.getByText("This block closed.").waitFor({ timeout: 10_000 });
  step("destroying the session shows that the block closed", true);
  step("the page threw no errors", pageErrors.length === 0, pageErrors.join("; "));
} finally {
  await secondBrowser?.close();
  await browser?.close();
  if (before !== null && rexSessions().length !== before.length) {
    try {
      rex("kill", label);
    } catch {
      // Already gone.
    }
  }
  server?.kill("SIGTERM");
}

const after = rexSessions();
step("Rex's session list is as it was", JSON.stringify(after) === JSON.stringify(before));
console.log(`${results.filter((result) => result.ok).length} of ${results.length} checks passed.`);
