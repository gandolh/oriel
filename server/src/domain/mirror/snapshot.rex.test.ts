import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ResizeMessage } from "../../lib/rex1.js";
import { rowsOf, testGhostty } from "../../testing/ghostty.js";
import { waitFor } from "../../testing/waitFor.js";
import { DataStream, readFormat, RexClient, RexError, SessionModel } from "../rex/index.js";
import { PICTURE_BYTES } from "./block-mirror.js";
import { Ghostty } from "./ghostty/binding.js";

const runtimeDir = process.env["XDG_RUNTIME_DIR"] ?? join("/run/user", String(process.getuid?.() ?? 1000));
const socketPath = process.env["REX_SOCKET"] ?? join(runtimeDir, "rex", "server.sock");
const label = `oriel-test-${randomBytes(4).toString("hex")}`;
const SHELL = "com.superlogical.terminal.shell";

async function listSessions(client: RexClient): Promise<string[]> {
  const result = (await client.call("session.list")) as {
    sessions: Array<{ session_id: string; label: string }> | null;
  };
  return (result.sessions ?? []).map((s) => `${s.session_id} ${s.label}`).sort();
}

async function until(check: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await check())) {
    if (performance.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Rex's own text of a block, every row of history and screen, with the blank rows at its end taken off. */
function textRows(text: string): string[] {
  const rows = text.split("\n").map((row) => row.trimEnd());
  while (rows.at(-1) === "") rows.pop();
  return rows;
}

// Rex's snapshot format is outside Ghostty's ABI promise: this is where a Rex update that changes it shows first.
describe("Rex's snapshot, decoded by the vendored libghostty", () => {
  let client: RexClient;
  let sessionId: string | null = null;
  let stream: DataStream | null = null;
  let before: string[] = [];

  beforeAll(async () => {
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    before = await listSessions(client);
  });

  afterAll(async () => {
    try {
      stream?.release();
      if (sessionId) {
        await client.call("session.destroy", { session_id: sessionId }).catch((err: unknown) => {
          if (!(err instanceof RexError && err.code === "session_not_found")) throw err;
        });
      }
    } finally {
      client.close();
    }
  });

  it("gives every row of history and screen that Rex's format text gives", async () => {
    const created = (await client.call("session.create", {
      label,
      initial_windows: [{ window_label: "main", layout: { block: { flavor: SHELL, label: "shell" } } }],
    })) as { session_id: string; initial_windows: Array<{ block_ids: string[] }> };
    const id = created.session_id;
    sessionId = id;
    const blockId = created.initial_windows[0]?.block_ids[0];
    if (!blockId) throw new Error("the new session has no block");
    const sessions = new SessionModel(client);
    await sessions.attach(id);
    await client.callBlock(id, blockId, "write", {
      data: "printf '\\033[1;31mred\\033[0m 日本 e\\xcc\\x81 \\xf0\\x9f\\x99\\x82\\n'; seq 1 3000; printf 'done\\n'\n",
    });
    await until(async () => (await readFormat(client, id, blockId, "text")).includes("\ndone\n"), "the output");
    await new Promise((resolve) => setTimeout(resolve, 500));

    const seen: { size: ResizeMessage | null; snapshot: Buffer | null } = { size: null, snapshot: null };
    stream = new DataStream({
      client,
      socketPath,
      sessionId: id,
      blockId,
      ensureAttached: () => sessions.attach(id),
      handlers: {
        onStartOver: () => undefined,
        onSnapshot: (message, bytes) => {
          seen.size = message;
          seen.snapshot = bytes;
        },
        onResize: () => undefined,
        onTheme: () => undefined,
        onChildExited: () => undefined,
        onBytes: () => undefined,
        onStatus: () => undefined,
      },
    });
    stream.start();
    await waitFor(() => seen.size !== null, "the snapshot", 15_000);
    const { size, snapshot: bytes } = seen;
    if (!size || !bytes) throw new Error("the snapshot was over Oriel's limit");
    const text = await readFormat(client, id, blockId, "text");

    const { terminal, end } = new Ghostty(testGhostty().module).decodeSnapshot(bytes, {
      maxContinuationBytes: 1 << 20,
      pictureBytes: PICTURE_BYTES,
      beforeHistory: () => undefined,
    });
    expect(end).toBe(bytes.length);
    expect({ cols: terminal.cols(), rows: terminal.rows() }).toEqual({ cols: size.cols, rows: size.rows });
    const decoded = rowsOf(terminal);
    expect(decoded.length).toBeGreaterThan(3000);
    expect(decoded).toEqual(textRows(text));
    terminal.free();
  });

  it("leaves the same sessions behind", async () => {
    stream?.release();
    stream = null;
    if (sessionId) await client.call("session.destroy", { session_id: sessionId });
    sessionId = null;
    expect(await listSessions(client)).toEqual(before);
  });
});
