// Brief 23's browser check: the avatars on the message box, in Chromium against the real Rex. See README.md.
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
const prefix = `oriel-test-${randomBytes(3).toString("hex")}`;
const labels = Array.from({ length: 12 }, (_, n) => `${prefix}-${n + 1}`);
const made = [];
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

/** A program's OSC 7501 report, as Claude Code writes it, typed into a shell. */
function report(fields) {
  return `printf '\\033]7501;${fields}\\033\\\\'`;
}

/** The screen's rows as xterm.js's DOM renderer draws them, trailing spaces trimmed. */
function screen(page) {
  return page.$$eval(".xterm-rows > div", (rows) => rows.map((row) => (row.textContent ?? "").trimEnd()));
}

function waitForLine(page, what, test, timeoutMs) {
  return until(what, async () => (await screen(page)).find(test), timeoutMs);
}

async function typeLine(page, text) {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** Types a marked `echo` and waits for its output, which proves the keys reached the open session's shell. */
async function typingReachesTheShell(page) {
  const marker = `reached-${randomBytes(3).toString("hex")}`;
  await typeLine(page, `echo ${marker}`);
  return Boolean(await waitForLine(page, marker, (row) => row === marker, 5_000).catch(() => null));
}

async function sttyRows(page) {
  const marker = `size-${randomBytes(3).toString("hex")}`;
  await typeLine(page, `echo ${marker} $(stty size)`);
  const line = await waitForLine(page, "stty size", (row) => new RegExp(`^${marker} \\d+ \\d+$`).test(row));
  return Number(line.split(" ")[1]);
}

/** Every avatar's id, character, frame, mark and box, and the strip's and the box's edges. */
function scene(page) {
  return page.evaluate(() => {
    const ground = document.querySelector("[data-avatar-ground]")?.getBoundingClientRect();
    // The message box's root carries data-agent-hidden.
    const box = document.querySelector("[data-agent-hidden]");
    return {
      ground: ground && { top: ground.top, bottom: ground.bottom, left: ground.left, right: ground.right },
      boxTop: box?.getBoundingClientRect().top ?? null,
      avatars: [...document.querySelectorAll("[data-avatar]")].map((element) => {
        const rect = element.getBoundingClientRect();
        const { avatar, character, frame, mark } = element.dataset;
        return { id: avatar, character, frame, mark, held: "held" in element.dataset, ...rect.toJSON() };
      }),
    };
  });
}

async function avatarById(page, id) {
  const { avatars } = await scene(page);
  return avatars.find((avatar) => avatar.id === id);
}

/** The centre of an avatar once nothing else is on top of it there, as a flyer passing over it can be. */
async function centreOf(page, id) {
  return until(`avatar ${id} uncovered`, async () => {
    const avatar = await avatarById(page, id);
    const [x, y] = [avatar.x + avatar.width / 2, avatar.y + avatar.height / 2];
    const top = await page.evaluate(
      ([px, py]) => document.elementFromPoint(px, py)?.closest("[data-avatar]")?.getAttribute("data-avatar"),
      [x, y],
    );
    return top === id ? [x, y] : null;
  });
}

async function makeSession(page, label) {
  await page.getByRole("textbox", { name: "New session" }).fill(label);
  await page.getByRole("button", { name: "Make a session" }).click();
  await page.getByRole("region", { name: `Terminal: ${label}` }).waitFor({ timeout: 15_000 });
  made.push(label);
}

/** Rests the pointer on an avatar until its tooltip shows, and returns the tooltip's lines. */
async function hoverLines(page, id) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const [x, y] = await centreOf(page, id);
    await page.mouse.move(x, y);
    await page.waitForTimeout(450);
    const tooltip = page.locator('[role="tooltip"]');
    if (await tooltip.count()) {
      const lines = await tooltip.locator("p").allTextContents();
      await page.mouse.move(5, 5);
      return lines;
    }
    await page.mouse.move(5, 5);
  }
  throw new Error(`no tooltip on avatar ${id}`);
}

async function clickAvatar(page, id) {
  const [x, y] = await centreOf(page, id);
  await page.mouse.click(x, y);
  await page.mouse.move(5, 5);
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
  // Times each animation frame callback the page's main chunk asks for: the avatars' loop, and not xterm.js's.
  await context.addInitScript(() => {
    const own = window.requestAnimationFrame.bind(window);
    window.__avatarFrames = [];
    window.requestAnimationFrame = (callback) => {
      const ours = /\/assets\/index-[^/]*\.js/.test(new Error().stack ?? "");
      return own((time) => {
        const start = performance.now();
        callback(time);
        if (ours) window.__avatarFrames.push(performance.now() - start);
      });
    };
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("dialog", (dialog) => void dialog.accept());

  await page.goto(link);
  await page.getByRole("heading", { name: "Sessions" }).waitFor();
  for (const label of labels.slice(0, 3)) await makeSession(page, label);
  step("makes three oriel-test- sessions from the page", rexSessions().length === before.length + 3);

  await until("three avatars", async () => (await scene(page)).avatars.length === 3);
  const lowest = new Map();
  const highest = new Map();
  let first = null;
  for (let n = 0; n < 60; n += 1) {
    const now = await scene(page);
    first ??= now;
    for (const avatar of now.avatars) {
      const gap = now.ground.bottom - avatar.bottom;
      lowest.set(avatar.id, Math.min(lowest.get(avatar.id) ?? Infinity, gap));
      highest.set(avatar.id, Math.max(highest.get(avatar.id) ?? -Infinity, gap));
    }
    await page.waitForTimeout(50);
  }
  const walkers = first.avatars.filter((avatar) => avatar.character !== "flyer");
  step(
    "three avatars walk on the box's top edge",
    Math.abs(first.ground.bottom - first.boxTop) < 1 &&
      [...lowest.values()].every((gap) => gap > -0.5) &&
      [...highest.values()].every((gap) => gap <= 48) &&
      walkers.every((avatar) => lowest.get(avatar.id) < 0.5),
    first.avatars.map((avatar) => `${avatar.character} ${lowest.get(avatar.id)}-${highest.get(avatar.id)} px up`).join(", "),
  );
  if (values.screenshots) await page.screenshot({ path: `${values.screenshots}/three.png` });

  // The open session is the last one made: give its terminal a title, then find each avatar's session by its tooltip.
  await page.locator(".xterm-screen").click();
  // The shell's prompt sets its own title each time it comes back, so the title is set and the shell left busy.
  await typeLine(page, `printf '\\033]2;%s\\007' avatar-title-check; sleep 60`);
  await page.waitForTimeout(800);
  const byLabel = new Map();
  for (const avatar of first.avatars) {
    const lines = await hoverLines(page, avatar.id);
    byLabel.set(lines[0], { id: avatar.id, lines });
  }
  const third = byLabel.get(labels[2]);
  step(
    "the tooltip shows a session's label and its terminal's title",
    labels.slice(0, 3).every((label) => byLabel.has(label)) && third?.lines[1] === "avatar-title-check",
    third?.lines.join(" | "),
  );

  const one = byLabel.get(labels[0]);
  await clickAvatar(page, one.id);
  await page.getByRole("region", { name: `Terminal: ${labels[0]}` }).waitFor();
  const current = await page.getByRole("button", { name: `Open ${labels[0]}` }).getAttribute("aria-current");
  step("a click on an avatar opens its session", current === "true");
  await until("the first session's prompt", async () => (await screen(page)).some((row) => /[$#]$/.test(row)));
  step("typing then reaches that session's shell", await typingReachesTheShell(page));
  await clickAvatar(page, one.id);
  step("a click on the open session's avatar leaves typing in its terminal", await typingReachesTheShell(page));

  const dragged = walkers[0] ?? first.avatars[0];
  const [fromX, fromY] = await centreOf(page, dragged.id);
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(fromX + 120, fromY - 260, { steps: 12 });
  await page.waitForTimeout(300);
  const held = await avatarById(page, dragged.id);
  const followed = Math.abs(held.x + held.width / 2 - (fromX + 120)) < 2 && held.y < fromY - 200;
  if (values.screenshots) await page.screenshot({ path: `${values.screenshots}/held.png` });
  await page.mouse.up();
  await page.mouse.move(5, 5);
  // A hopper strides once it walks again, so the floor is looked for over a few seconds, not at one moment.
  let lowestAfter = Infinity;
  let landFrame = false;
  for (let n = 0; n < 60; n += 1) {
    const now = await scene(page);
    const avatar = now.avatars.find((one) => one.id === dragged.id);
    lowestAfter = Math.min(lowestAfter, now.ground.bottom - avatar.bottom);
    landFrame ||= avatar.frame === "land";
    await page.waitForTimeout(50);
  }
  const back = dragged.character === "flyer" ? lowestAfter <= 48 : Math.abs(lowestAfter) < 0.5 && landFrame;
  step(
    "a drag holds the avatar under the pointer, and on release it lands back on the floor",
    held.held && /^held/.test(held.frame) && followed && back,
    `${dragged.character}, lowest ${lowestAfter} px above the floor after, landing frame ${landFrame ? "seen" : "not seen"}`,
  );
  step("typing still reaches the shell after the drag", await typingReachesTheShell(page));

  // The first session reports working, blocked, then done while the second is open, so its finish stays unseen.
  await typeLine(
    page,
    [
      "sleep 2",
      report("state=working:app=oriel-test"),
      "sleep 3",
      report("state=blocked:app=oriel-test:kind=permission"),
      "sleep 3",
      report("state=done:app=oriel-test"),
    ].join("; "),
  );
  await page.getByRole("button", { name: `Open ${labels[1]}` }).click();
  const marks = [];
  const end = Date.now() + 12_000;
  while (Date.now() < end) {
    const mark = (await avatarById(page, one.id)).mark;
    if (marks.at(-1) !== mark) marks.push(mark);
    if (mark === "check") break;
    await page.waitForTimeout(100);
  }
  const shown = marks.map((mark) => (mark.startsWith("think") ? "think" : mark)).filter((mark, n, all) => mark !== all[n - 1]);
  step(
    "working, blocked with kind=permission, then done show the bubble, !, then the check",
    /think,alert,check$/.test(shown.filter((mark) => mark !== "").join(",")),
    shown.join(" > "),
  );
  if (values.screenshots) await page.screenshot({ path: `${values.screenshots}/check.png` });
  await clickAvatar(page, one.id);
  await until("the check to clear", async () => (await avatarById(page, one.id)).mark === "", 5_000);
  step("opening the session clears the check", true);

  await page.locator(".xterm-screen").click();
  const withStrip = await sttyRows(page);
  await page.getByRole("switch", { name: "Avatars" }).click();
  await until("the strip to go", async () => (await scene(page)).ground === undefined);
  await page.locator(".xterm-screen").click();
  const without = await until("the terminal to grow", async () => {
    const rows = await sttyRows(page);
    return rows > withStrip ? rows : null;
  });
  step(
    "the switch hides the avatars and the strip, and the terminal grows",
    (await scene(page)).avatars.length === 0,
    `${withStrip} rows, then ${without}`,
  );
  await page.getByRole("switch", { name: "Avatars" }).click();
  await until("the avatars back", async () => (await scene(page)).avatars.length === 3);

  for (const label of labels.slice(3)) await makeSession(page, label);
  await until("twelve avatars", async () => (await scene(page)).avatars.length === 12, 15_000);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(1000);
  await page.evaluate(() => (window.__avatarFrames.length = 0));
  await page.waitForTimeout(5000);
  const frames = (await page.evaluate(() => window.__avatarFrames)).sort((a, b) => a - b);
  const at = (share) => frames[Math.min(frames.length - 1, Math.floor(frames.length * share))] ?? Infinity;
  step(
    "twelve avatars take under 1 ms a frame",
    frames.length > 100 && at(0.95) < 1,
    `${frames.length} frames: median ${at(0.5).toFixed(3)} ms, 95th percentile ${at(0.95).toFixed(3)} ms, most ${frames.at(-1)?.toFixed(3)} ms`,
  );
  if (values.screenshots) await page.screenshot({ path: `${values.screenshots}/twelve.png` });

  step("the page threw no errors", pageErrors.length === 0, pageErrors.join("; "));
} finally {
  await browser?.close();
  for (const label of made) {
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
