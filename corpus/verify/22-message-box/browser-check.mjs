// Brief 22's browser check: the message box under the terminal, in Chromium against the real Rex. See README.md.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "7692" },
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
    .sessions.map((session) => session.session_id)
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

function terminalHasFocus(page) {
  return page.evaluate(() => document.activeElement?.classList.contains("xterm-helper-textarea") ?? false);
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
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("dialog", (dialog) => void dialog.accept());

  await page.goto(link);
  await page.getByRole("heading", { name: "Sessions" }).waitFor();
  await page.getByRole("textbox", { name: "New session" }).fill(label);
  await page.getByRole("button", { name: "Make a session" }).click();
  await page.getByRole("region", { name: `Terminal: ${label}` }).waitFor();
  await until("the shell's prompt", () => lastLineIsPrompt(page), 15_000);
  step("makes an oriel-test- session from the page", rexSessions().length === before.length + 1);

  const box = page.getByRole("textbox", { name: "Message to the terminal" });
  await box.click();
  await page.keyboard.type("echo hello");
  await page.keyboard.press("Enter");
  await waitForLine(page, "hello", (row) => row === "hello");
  step("echo hello sent from the box runs in the shell", (await box.inputValue()) === "");
  if (values.screenshots) await page.screenshot({ path: `${values.screenshots}/box.png` });

  await box.click();
  await page.keyboard.type("cat -n");
  await page.keyboard.press("Enter");
  await until("cat to start", async () => (await screen(page)).some((row) => row.endsWith("cat -n")));
  await page.waitForTimeout(300);
  await page.keyboard.type("first line");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("second line");
  await page.keyboard.press("Enter");
  await waitForLine(page, "cat's second line", (row) => /^\s+2\s+second line$/.test(row));
  // Both lines reach the terminal before cat answers, so the terminal's echo of the second line can share a row
  // with cat's first: look for cat's numbered lines anywhere on a row.
  const output = (await screen(page)).join("\n");
  step(
    "two lines sent to cat -n arrive as two lines",
    /\s1\s+first line$/m.test(output) && /^\s+2\s+second line$/m.test(output) && !/\s3\s/.test(output),
  );

  await page.keyboard.press("Escape");
  step("Escape gives focus back to the terminal", await terminalHasFocus(page));
  await page.keyboard.press("Control+c");
  await until("the prompt after cat", () => lastLineIsPrompt(page));
  await typeLine(page, "echo typed-in-the-terminal");
  await waitForLine(page, "the terminal's own typing", (row) => row === "typed-in-the-terminal");
  step("typing in the terminal still works", true);

  const height = () => box.evaluate((field) => field.getBoundingClientRect().height);
  const scrolls = () => box.evaluate((field) => field.scrollHeight > field.clientHeight);
  await box.click();
  const oneLine = await height();
  await page.keyboard.press("Shift+Enter");
  const twoLines = await until("the box to grow", async () => {
    const now = await height();
    return now > oneLine + 1 ? now : null;
  });
  for (let n = 0; n < 4; n += 1) await page.keyboard.press("Shift+Enter");
  const sixLines = await until("the box to grow to six lines", async () => {
    const now = await height();
    return now > twoLines + 1 ? now : null;
  });
  const sixScrolls = await scrolls();
  await page.keyboard.press("Shift+Enter");
  await until("the seventh line", async () => (await box.inputValue()).split("\n").length === 7);
  const sevenLines = await height();
  const sevenScrolls = await scrolls();
  step(
    "the box grows from one line to six, then scrolls",
    Math.abs(sevenLines - sixLines) < 1 && !sixScrolls && sevenScrolls,
    `${oneLine}, ${twoLines}, ${sixLines}, ${sevenLines} px`,
  );
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await until("the box back to one line", async () => Math.abs((await height()) - oneLine) < 1, 5_000);

  await page.keyboard.type("seq 1 200 | LESS= less");
  await page.keyboard.press("Enter");
  await until("less", async () => (await screen(page))[0] === "1");
  await until("the box disabled", () => box.isDisabled(), 5_000);
  const note = await page.getByText(/takes keys directly/).isVisible();
  step("with less open the box is disabled and says why", note);
  if (values.screenshots) await page.screenshot({ path: `${values.screenshots}/less.png` });
  step("and the focus went to the terminal", await terminalHasFocus(page));

  await page.reload();
  await openSession(page);
  await until("less after the reload", async () => (await screen(page))[0] === "1");
  await until("the box disabled after the reload", () => box.isDisabled(), 5_000);
  step("after a reload with less open, the box is still disabled", true);

  await page.keyboard.press("q");
  await until("the prompt after less", () => lastLineIsPrompt(page));
  await until("the box enabled", async () => !(await box.isDisabled()), 5_000);
  step("q in the terminal quits less, and the box is enabled again", true);

  const shown = await sttySize(page);
  const boxSwitch = page.getByRole("switch", { name: "Message box" });
  await boxSwitch.click();
  await box.waitFor({ state: "detached" });
  await page.locator(".xterm-screen").click();
  const hidden = await until("the terminal to grow", async () => {
    const size = await sttySize(page);
    return size.rows > shown.rows ? size : null;
  });
  step("hiding the box gives the terminal its rows back", true, `${shown.rows} rows, then ${hidden.rows}`);
  await boxSwitch.click();
  await box.waitFor();

  step("the page threw no errors", pageErrors.length === 0, pageErrors.join("; "));
} finally {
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
