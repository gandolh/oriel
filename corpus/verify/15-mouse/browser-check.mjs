// Brief 15's browser check: the mouse and the wheel in Oriel's page, in Chromium against the real Rex. See README.md.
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
// Turns on drag reporting in SGR form and prints what arrives; Ctrl+C ends it, as isig stays on.
const PRINTER = "printf '\\033[?1002h\\033[?1006h'; stty raw -echo isig; cat -v";
const PRINTER_OFF = "stty sane; printf '\\033[?1002l\\033[?1006l'; clear";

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

/** The screen as one string, so a report that wrapped onto the next row still reads whole. */
async function joined(page) {
  return (await page.$$eval(".xterm-rows > div", (rows) => rows.map((row) => row.textContent ?? ""))).join("");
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

/** The page position of a point inside a cell, as a fraction of the cell from its top-left corner. */
async function cellPoint(page, size, x, y, fx = 0.5, fy = 0.5) {
  const box = await page.locator(".xterm-screen").boundingBox();
  return { x: box.x + ((x + fx) * box.width) / size.cols, y: box.y + ((y + fy) * box.height) / size.rows };
}

async function clickCell(page, size, x, y) {
  const point = await cellPoint(page, size, x, y);
  await page.mouse.click(point.x, point.y);
}

/** A drag at a hand's pace: the page sends at most 60 moves a second, and a move still waiting at the release is dropped. */
async function dragCells(page, size, from, to) {
  const start = await cellPoint(page, size, from.x, from.y);
  const end = await cellPoint(page, size, to.x, to.y);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let n = 1; n <= 6; n += 1) {
    await page.mouse.move(start.x + ((end.x - start.x) * n) / 6, start.y + ((end.y - start.y) * n) / 6);
    await page.waitForTimeout(40);
  }
  await page.mouse.up();
}

const sgr = (code, x, y, end = "M") => `^[[<${code};${x + 1};${y + 1}${end}`;

async function startPrinter(page) {
  await typeLine(page, PRINTER);
  await until("the printer to start", async () => (await joined(page)).includes("cat -v"));
  await page.waitForTimeout(500);
}

async function waitForReports(page, what, reports) {
  await until(what, async () => (await joined(page)).includes(reports.join("")), 5_000);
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
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://oriel.localhost:${port}` });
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
  const size = await sttySize(page);
  step("makes an oriel-test- session from the page", rexSessions().length === before.length + 1, `${size.cols}x${size.rows}`);

  await startPrinter(page);
  await clickCell(page, size, 10, 2);
  await waitForReports(page, "the click's reports", [sgr(0, 10, 2), sgr(0, 10, 2, "m")]);
  step("a click reaches a program with mouse reporting on, at its cell", true);

  await dragCells(page, size, { x: 5, y: 4 }, { x: 9, y: 4 });
  await waitForReports(page, "the drag's last move and release", [sgr(32, 9, 4), sgr(0, 9, 4, "m")]);
  const drag = await joined(page);
  step("a drag reaches it as a press, moves with the button held and a release", drag.includes(sgr(0, 5, 4)));

  await page.mouse.move(...Object.values(await cellPoint(page, size, 3, 6)));
  await page.mouse.wheel(0, 100);
  await waitForReports(page, "one notch down", [sgr(65, 3, 6)]);
  step("the wheel reaches it as one report a notch", true);

  await page.reload();
  await openSession(page);
  await until("the reports on the screen again", async () => (await joined(page)).includes(sgr(65, 3, 6)));
  await clickCell(page, size, 20, 3);
  await waitForReports(page, "the click after the reload", [sgr(0, 20, 3), sgr(0, 20, 3, "m")]);
  await dragCells(page, size, { x: 2, y: 7 }, { x: 4, y: 8 });
  await waitForReports(page, "the drag after the reload", [sgr(32, 4, 8), sgr(0, 4, 8, "m")]);
  step("after a reload, a click and a drag still reach it", true);

  const rows = await screen(page);
  const row = rows.findIndex((text) => text.includes("cat -v"));
  const column = rows[row].indexOf("printf");
  const reportsBefore = await joined(page);
  await page.keyboard.down("Shift");
  const from = await cellPoint(page, size, column, row, 0.2);
  const to = await cellPoint(page, size, column + 6, row, -0.2);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await page.keyboard.press("Control+Shift+C");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  await page.waitForTimeout(300);
  step(
    "Shift and drag selects text, and the program hears nothing",
    copied === "printf" && (await joined(page)) === reportsBefore,
    JSON.stringify(copied),
  );

  await page.keyboard.press("Control+c");
  await until("the prompt after the printer", () => lastLineIsPrompt(page));
  await typeLine(page, PRINTER_OFF);
  await until("a clear screen", async () => (await screen(page)).filter((text) => text !== "").length === 1);

  await typeLine(page, "seq 1 200 | LESS= less");
  await waitForLine(page, "less", (text) => text === "1");
  const firstRow = async () => (await screen(page))[0];
  await until("less from 1", async () => (await firstRow()) === "1");
  await page.mouse.move(...Object.values(await cellPoint(page, size, 10, 10)));
  await page.mouse.wheel(0, 100);
  await until("less moved", async () => (await firstRow()) !== "1", 5_000);
  await page.waitForTimeout(300);
  const down = await firstRow();
  await page.mouse.wheel(0, -100);
  await until("less moved back", async () => (await firstRow()) === "1", 5_000);
  step("the wheel moves less three lines a notch, down and back", down === "4", `first row ${down}`);
  await page.keyboard.press("q");
  await until("the prompt after less", () => lastLineIsPrompt(page));

  await typeLine(page, "clear; seq 1 100");
  await until("the numbers and the prompt", async () => {
    const shown = await screen(page);
    return shown.includes("100") && (await lastLineIsPrompt(page));
  });
  await page.mouse.wheel(0, -300);
  await until("the history to scroll", async () => !(await lastLineIsPrompt(page)), 5_000);
  const scrolled = await screen(page);
  step(
    "the wheel scrolls the history at a shell prompt",
    !scrolled.includes("100") && scrolled.some((text) => /^\d+$/.test(text)),
    `bottom row ${JSON.stringify(scrolled.filter((text) => text !== "").at(-1))}`,
  );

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
