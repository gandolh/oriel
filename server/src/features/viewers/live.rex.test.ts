import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { VIEWER_CLOSE } from "@oriel/shared";
import xtermHeadless from "@xterm/headless";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { StreamsManager } from "../../domain/mirror/index.js";
import { readFormat, RexClient, RexError, SessionModel } from "../../domain/rex/index.js";
import { sameScreen } from "../../lib/screen-text.js";
import { listenOnHosts } from "../../listen.js";
import { TEST_PORT, TEST_SECRET, TEST_VERSION } from "../../testing/buildTestApp.js";
import { testBinders } from "../../testing/listenTestApp.js";
import { openViewer, viewerPath, type TestViewer } from "../../testing/viewer-client.js";
import { waitFor } from "../../testing/waitFor.js";

const { Terminal } = xtermHeadless;

const runtimeDir = process.env["XDG_RUNTIME_DIR"] ?? join("/run/user", String(process.getuid?.() ?? 1000));
const socketPath = process.env["REX_SOCKET"] ?? join(runtimeDir, "rex", "server.sock");
const label = `oriel-test-${randomBytes(4).toString("hex")}`;
const SHELL = "com.superlogical.terminal.shell";
const CTRL_C = {
  key: "key_c",
  mods: "ctrl",
  consumed_mods: "",
  text: "",
  unshifted_codepoint: 0x63,
  composing: false,
  action: "press",
} as const;

async function until(check: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await check())) {
    if (performance.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function listSessions(client: RexClient): Promise<string[]> {
  const result = (await client.call("session.list")) as {
    sessions: Array<{ session_id: string; label: string }> | null;
  };
  return (result.sessions ?? []).map((s) => `${s.session_id} ${s.label}`).sort();
}

async function viewerLines(viewer: TestViewer): Promise<{ lines: string[]; rows: number } | null> {
  const snapshot = viewer.messages.findLast((m) => m.type === "snapshot");
  const screen = viewer.screen();
  if (!snapshot || screen === null) return null;
  const term = new Terminal({ cols: snapshot.cols, rows: snapshot.rows, scrollback: 5000, allowProposedApi: true });
  await new Promise<void>((resolve) => term.write(screen, resolve));
  const lines: string[] = [];
  const buffer = term.buffer.active;
  for (let y = 0; y < buffer.length; y += 1) lines.push(buffer.getLine(y)?.translateToString(true) ?? "");
  term.dispose();
  return { lines, rows: snapshot.rows };
}

describe("viewing a block of the real Rex through the route", () => {
  let client: RexClient;
  let app: FastifyInstance | null = null;
  let port = 0;
  let sessionId: string | null = null;
  let before: string[] = [];
  const viewers: TestViewer[] = [];

  beforeAll(async () => {
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    before = await listSessions(client);
    const sessions = new SessionModel(client);
    const streams = new StreamsManager({ client, sessions, socketPath });
    app = await buildApp({
      config: { version: TEST_VERSION, publicPort: TEST_PORT },
      secret: TEST_SECRET,
      webDist: "/nonexistent-web-dist",
      rex: client,
      sessions,
      streams,
    });
    port = await listenOnHosts(app, ["127.0.0.1"], 0, testBinders(app));
  });

  afterAll(async () => {
    try {
      for (const viewer of viewers) viewer.socket.terminate();
      if (sessionId) {
        await client.call("session.destroy", { session_id: sessionId }).catch((err: unknown) => {
          if (!(err instanceof RexError && err.code === "session_not_found")) throw err;
        });
      }
      await app?.close();
    } finally {
      client.close();
    }
  });

  async function showsRexScreen(viewer: TestViewer, id: string, blockId: string): Promise<boolean> {
    const screen = await viewerLines(viewer);
    if (!screen) return false;
    return sameScreen(screen.lines, await readFormat(client, id, blockId, "text"), screen.rows);
  }

  async function settles(id: string, blockId: string): Promise<void> {
    const deadline = performance.now() + 15_000;
    for (const viewer of viewers) {
      while (!(await showsRexScreen(viewer, id, blockId))) {
        if (performance.now() > deadline) throw new Error("a viewer's screen never matched Rex's text");
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
  }

  it("shows two viewers the screen, takes typing and keys, passes a resize and a claim, and closes on destroy", async () => {
    const created = (await client.call("session.create", {
      label,
      initial_windows: [{ window_label: "main", layout: { block: { flavor: SHELL, label: "shell" } } }],
    })) as { session_id: string; initial_windows: Array<{ block_ids: string[] }> };
    const id = created.session_id;
    sessionId = id;
    const blockId = created.initial_windows[0]?.block_ids[0];
    if (!blockId) throw new Error("the new session has no block");

    const path = viewerPath(id, blockId);
    const a = await openViewer(port, path);
    viewers.push(a);
    const b = await openViewer(port, path);
    viewers.push(b);
    await waitFor(() => viewers.every((v) => v.messages.some((m) => m.type === "snapshot")), "both snapshots", 15_000);
    await settles(id, blockId);

    a.send({ type: "input", data: "seq 1 50\r" });
    await waitFor(() => viewers.every((v) => /49\r?\n50/.test(v.text())), "the numbers on both viewers", 15_000);
    await settles(id, blockId);

    a.send({ type: "input", data: "sleep 30\r" });
    await waitFor(() => b.text().includes("sleep 30"), "the sleep on the screen", 10_000);
    await new Promise((resolve) => setTimeout(resolve, 500));
    b.send({ type: "key", key: CTRL_C });
    a.send({ type: "input", data: "echo oriel-$((40+2))\r" });
    await waitFor(() => viewers.every((v) => v.text().includes("oriel-42")), "the echo after the interrupt", 10_000);
    await settles(id, blockId);

    a.send({ type: "focus", action: "in" });
    a.send({ type: "focus", action: "out" });
    const resizes = (viewer: TestViewer) => viewer.messages.filter((m) => m.type === "resize");
    a.send({ type: "resize", cols: 100, rows: 30 });
    await waitFor(
      () => viewers.every((v) => resizes(v).some((m) => m.cols === 100 && m.rows === 30)),
      "the resize on both viewers",
      10_000,
    );
    const size = () => client.callBlock(id, blockId, "size") as Promise<{ owner: string | null }>;
    expect((await size()).owner).toBeNull();
    b.send({ type: "resize", cols: 90, rows: 28, claim: true });
    await waitFor(
      () => viewers.every((v) => resizes(v).some((m) => m.cols === 90 && m.rows === 28)),
      "the claimed size on both viewers",
      10_000,
    );
    expect((await size()).owner).toEqual(expect.any(String));
    expect(viewers.flatMap((v) => v.messages).filter((m) => m.type === "error")).toEqual([]);

    await client.call("session.destroy", { session_id: id });
    sessionId = null;
    const closes = await Promise.all(viewers.map((v) => v.closed));
    expect(closes.map((c) => c.code)).toEqual([VIEWER_CLOSE.blockClosed, VIEWER_CLOSE.blockClosed]);
  });

  it("sends a click and a notch of the wheel to a program that asked for the mouse, as it asked", async () => {
    const created = (await client.call("session.create", {
      label,
      initial_windows: [{ window_label: "main", layout: { block: { flavor: SHELL, label: "shell" } } }],
    })) as { session_id: string; initial_windows: Array<{ block_ids: string[] }> };
    const id = created.session_id;
    sessionId = id;
    const blockId = created.initial_windows[0]?.block_ids[0];
    if (!blockId) throw new Error("the new session has no block");
    const viewer = await openViewer(port, viewerPath(id, blockId));
    viewers.push(viewer);
    await waitFor(() => viewer.messages.some((m) => m.type === "snapshot"), "the snapshot", 15_000);
    await until(async () => {
      const screen = await viewerLines(viewer);
      return /[$#] ?$/.test(screen?.lines.filter((line) => line !== "").at(-1) ?? "");
    }, "the prompt");

    viewer.send({ type: "input", data: "printf '\\033[?1000h\\033[?1006h'; stty raw -echo; cat -v\r" });
    await until(async () => {
      const { modes } = (await client.callBlock(id, blockId, "modes")) as {
        modes: Array<{ number: number; set: boolean }>;
      };
      return modes.some((mode) => mode.number === 1006 && mode.set);
    }, "the program to ask for the mouse");
    await new Promise((resolve) => setTimeout(resolve, 300));

    viewer.send({ type: "mouse", action: "press", button: "left", buttons: ["left"], x: 10, y: 2, mods: [] });
    viewer.send({ type: "mouse", action: "release", button: "left", buttons: [], x: 10, y: 2, mods: [] });
    viewer.send({ type: "wheel", direction: "down", x: 3, y: 4, mods: ["ctrl"] });
    await waitFor(
      () => viewer.text().includes("^[[<0;11;3M^[[<0;11;3m^[[<81;4;5M"),
      "the reports, written as SGR",
      10_000,
    );
    expect(viewer.messages.filter((m) => m.type === "error")).toEqual([]);

    await client.call("session.destroy", { session_id: id });
    sessionId = null;
    expect((await viewer.closed).code).toBe(VIEWER_CLOSE.blockClosed);
  });

  it("leaves the same sessions behind", async () => {
    expect(await listSessions(client)).toEqual(before);
  });
});
