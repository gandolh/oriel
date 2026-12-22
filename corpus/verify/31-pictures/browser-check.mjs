// Brief 31's browser check: pictures in Oriel's page, in Chromium with WebGL against the real Rex. See README.md.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { kittyCommand, picturePng } from "../../../server/src/testing/kitty-picture.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "7694" },
    "no-build": { type: "boolean", default: false },
    shots: { type: "string" },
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
const folder = mkdtempSync(join(tmpdir(), "oriel-pictures-"));
let passed = 0;

function step(name, ok, detail = "") {
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
  if (!ok) throw new Error(`${name} failed`);
  passed += 1;
}

async function until(what, check, timeoutMs = 15_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function typeLine(page, text) {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

let asked = 0;
/** The block's size as a program in it sees it, by way of a file: with WebGL the page's text can't be read. */
async function sttySize(page) {
  asked += 1;
  const file = join(folder, `size-${asked}`);
  await typeLine(page, `stty size > ${file}`);
  const [rows, cols] = await until("stty size", () => {
    try {
      const numbers = readFileSync(file, "utf8").trim().split(" ").map(Number);
      return numbers.length === 2 && numbers;
    } catch {
      return null;
    }
  });
  return { cols, rows };
}

/** Sizes the window until the block has this many cells. */
async function fit(page, cols, rows) {
  for (let tries = 0; tries < 8; tries += 1) {
    const size = await sttySize(page);
    if (size.cols === cols && size.rows === rows) return;
    const box = await page.locator(".xterm-screen").boundingBox();
    const { width, height } = page.viewportSize();
    await page.setViewportSize({
      width: Math.round(width + (cols - size.cols) * (box.width / size.cols)),
      height: Math.round(height + (rows - size.rows) * (box.height / size.rows)),
    });
    await page.waitForTimeout(700);
  }
  throw new Error(`could not make the block ${cols}x${rows}`);
}

/** The cells the page's pictures cover: the first column and row, how many, and the share of their pixels painted. */
function painted(page, { cols, rows }) {
  return page.evaluate(
    ([cols, rows]) => {
      const canvas = document.querySelector('.xterm-screen > canvas[aria-hidden="true"]');
      if (!canvas?.width) return null;
      const { data, width, height } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let [left, top, right, bottom, count] = [width, height, -1, -1, 0];
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (data[(y * width + x) * 4 + 3] < 128) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
          count += 1;
        }
      }
      if (count === 0) return null;
      const cell = { width: width / cols, height: height / rows };
      return [
        Math.round(left / cell.width),
        Math.round(top / cell.height),
        Math.round((right + 1 - left) / cell.width),
        Math.round((bottom + 1 - top) / cell.height),
        count / ((right + 1 - left) * (bottom + 1 - top)) > 0.99,
      ].join(" ");
    },
    [cols, rows],
  );
}

async function expectPainted(name, page, size, expected) {
  let last = null;
  const ok = await until(name, async () => (last = await painted(page, size)) === expected, 8_000).catch(() => false);
  step(name, ok, ok ? `at column, row, columns, rows ${last}` : `${last}, not ${expected}`);
}

async function shot(page, name) {
  if (values.shots) await page.locator(".xterm-screen").screenshot({ path: join(values.shots, `${name}.png`) });
}

const usesWebgl = (page) =>
  page.$$eval(".xterm-screen canvas", (all) =>
    all.some((canvas) => canvas.ariaHidden !== "true" && canvas.getContext("webgl2") !== null),
  );

const env = { ...process.env, ORIEL_PORT: port, ORIEL_HOST: "127.0.0.1", ORIEL_SECRET_FILE: secretFile };
let server;
let browser;
let made = false;

try {
  if (!values["no-build"]) execFileSync("npm", ["run", "build"], { cwd: repo, stdio: "inherit" });
  writeFileSync(
    join(folder, "direct"),
    `IMG\r\n${kittyCommand("a=T,q=2,f=100,i=7,c=8,r=4", picturePng())}\r\nAFTER\r\n`,
  );
  const cells = ["\u0305", "\u030D", "\u030E", "\u0310"].map((mark) => {
    return `\x1b[38;5;8m\u{10EEEE}${mark}\u0305${"\u{10EEEE}".repeat(7)}\x1b[0m\r\n`;
  });
  writeFileSync(
    join(folder, "placeholders"),
    `IMG\r\n${kittyCommand("a=T,q=2,U=1,f=100,i=8,c=8,r=4", picturePng())}${cells.join("")}AFTER\r\n`,
  );

  server = spawn("node", ["server/dist/server.js"], { cwd: repo, env, stdio: ["ignore", "ignore", "inherit"] });
  const link = await until("Oriel to start", () => {
    try {
      const link = ["scripts/link.mjs", "--port", port];
      return execFileSync("node", link, { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    } catch {
      return null;
    }
  });

  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://oriel.localhost:${port}` });
  const errors = [];
  context.on("weberror", (error) => errors.push(error.error().message));
  const page = await context.newPage();
  page.on("dialog", (dialog) => void dialog.accept());

  const openTerminal = async (tab) => {
    await tab.getByRole("button", { name: label }).click();
    await tab.locator(".xterm-screen").waitFor();
  };

  await page.goto(link);
  await page.getByRole("textbox", { name: "New session" }).fill(label);
  await page.getByRole("button", { name: "Make a session" }).click();
  made = true;
  await page.locator(".xterm-screen").waitFor();
  await page.waitForTimeout(1_500);
  await typeLine(page, `cd ${folder}; PS1='$ '`);
  step("the terminal draws with WebGL", await usesWebgl(page));

  for (const size of [
    { cols: 80, rows: 24 },
    { cols: 250, rows: 60 },
  ]) {
    const name = `${size.cols} by ${size.rows}`;
    await fit(page, size.cols, size.rows);
    await typeLine(page, "clear; cat direct");
    // The screen starts at IMG, so the picture is on the 4 rows from row 1.
    await expectPainted(`the picture shows at ${name}`, page, size, "0 1 8 4 true");
    await shot(page, `direct-${size.cols}x${size.rows}`);
  }

  const size = { cols: 250, rows: 60 };
  await page.reload();
  await openTerminal(page);
  await expectPainted("it is there after a reload", page, size, "0 1 8 4 true");

  const second = await context.newPage();
  second.on("dialog", (dialog) => void dialog.accept());
  await second.setViewportSize(page.viewportSize());
  await second.goto(`http://oriel.localhost:${port}/`);
  await openTerminal(second);
  await expectPainted("it is there in a second tab", second, size, "0 1 8 4 true");
  await second.close({ runBeforeUnload: false });

  await page.bringToFront();
  const box = await page.locator(".xterm-screen").boundingBox();
  const at = (col, row) => [box.x + (col * box.width) / size.cols, box.y + ((row + 0.5) * box.height) / size.rows];
  await page.mouse.move(...at(0.1, 0));
  await page.mouse.down();
  await page.mouse.move(...at(4, 3), { steps: 5 });
  await page.mouse.move(...at(5, 5), { steps: 5 });
  await page.mouse.up();
  await shot(page, "selected");
  await page.keyboard.press("Control+c");
  const copied = await until("the copied text", () => page.evaluate(() => navigator.clipboard.readText()));
  step("a selection goes across it", /^IMG\s+AFTER$/.test(copied), JSON.stringify(copied));

  await typeLine(page, "clear");
  await expectPainted("clearing the screen takes it away", page, size, null);
  await typeLine(page, "clear; cat placeholders");
  await expectPainted("placeholders show one", page, size, "0 1 8 4 true");
  await shot(page, "placeholders");
  step("the page threw nothing", errors.length === 0, errors.join("; "));
} finally {
  await browser?.close();
  if (made) execFileSync("rex", ["kill", label], { stdio: "ignore" });
  server?.kill("SIGTERM");
  rmSync(folder, { recursive: true, force: true });
}
console.log(`${passed} checks passed.`);
