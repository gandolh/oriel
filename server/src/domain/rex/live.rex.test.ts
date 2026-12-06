import { randomBytes } from "node:crypto";
import { join } from "node:path";
import xtermHeadless from "@xterm/headless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sameScreen } from "../../lib/screen-text.js";
import { StreamsManager, type BlockHandle } from "../mirror/index.js";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient, type ResetInfo } from "./client.js";
import { RexError } from "./errors.js";
import { readFormat } from "./format.js";
import { SessionModel } from "./sessions.js";

const { Terminal } = xtermHeadless;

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

describe("the control connection against the real Rex", () => {
  let client: RexClient;
  let model: SessionModel;
  let sessionId: string | null = null;
  let before: string[] = [];
  const resets: ResetInfo[] = [];

  beforeAll(async () => {
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    model = new SessionModel(client);
    client.onReset((r) => resets.push(r));
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    await waitFor(() => resets.length === 1, "the first reset", 10_000);
    before = await listSessions(client);
  });

  afterAll(async () => {
    try {
      if (sessionId) {
        await waitFor(() => client.getStatus().state === "ready", "ready before cleanup", 10_000);
        await client.call("session.destroy", { session_id: sessionId }).catch((err: unknown) => {
          if (!(err instanceof RexError && err.code === "session_not_found")) throw err;
        });
      }
    } finally {
      client.close();
    }
  });

  it("bootstraps with the sessions Rex has", () => {
    expect(
      model
        .sessions()
        .map((s) => `${s.session_id} ${s.label}`)
        .sort(),
    ).toEqual(before);
  });

  it("creates, attaches, follows a view change, reconnects with the token, and cleans up", async () => {
    const created = (await client.call("session.create", {
      label,
      initial_windows: [{ window_label: "main", layout: { block: { flavor: SHELL, label: "shell" } } }],
    })) as { session_id: string };
    sessionId = created.session_id;
    await waitFor(() => model.sessions().some((s) => s.session_id === created.session_id), "session_created");

    const view = await model.attach(created.session_id);
    const firstWindow = view.windows?.[0];
    expect(firstWindow?.layers?.[0]?.blocks?.[0]?.flavor).toBe(SHELL);

    await client.call("session.new_window", {
      session_id: created.session_id,
      window_label: "second",
      layout: { block: { flavor: SHELL } },
    });
    await waitFor(() => model.view(created.session_id)?.windows?.length === 2, "the second window in the view");

    const resetsBefore = resets.length;
    client.dropConnection();
    await waitFor(() => resets.length === resetsBefore + 1, "a reset after the drop", 15_000);
    expect(resets.at(-1)).toEqual({ resumed: true });
    await client.call("session.set_label", { session_id: created.session_id, label: `${label}-b` });
    await waitFor(() => model.view(created.session_id)?.label === `${label}-b`, "the new label in the view");

    await client.call("session.destroy", { session_id: created.session_id });
    sessionId = null;
    await waitFor(() => !model.sessions().some((s) => s.session_id === created.session_id), "session_destroyed");
    expect(model.view(created.session_id)).toBeUndefined();
  });

  it("leaves the same sessions behind", async () => {
    expect(await listSessions(client)).toEqual(before);
  });
});

describe("a block's stream and mirror against the real Rex", () => {
  const streamLabel = `oriel-test-${randomBytes(4).toString("hex")}`;
  let client: RexClient;
  let model: SessionModel;
  let manager: StreamsManager;
  let sessionId: string | null = null;
  let before: string[] = [];

  beforeAll(async () => {
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    model = new SessionModel(client);
    manager = new StreamsManager({ client, sessions: model, socketPath });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    before = await listSessions(client);
  });

  afterAll(async () => {
    try {
      manager.close();
      if (sessionId) {
        await client.call("session.destroy", { session_id: sessionId }).catch((err: unknown) => {
          if (!(err instanceof RexError && err.code === "session_not_found")) throw err;
        });
      }
    } finally {
      client.close();
    }
  });

  async function screenMatchesRex(handle: BlockHandle, id: string, blockId: string): Promise<boolean> {
    const snapshot = await handle.mirror.snapshot();
    if (!snapshot) return false;
    const term = new Terminal({ cols: snapshot.cols, rows: snapshot.rows, scrollback: 5000, allowProposedApi: true });
    await new Promise<void>((resolve) => term.write(snapshot.data, resolve));
    const lines: string[] = [];
    const buffer = term.buffer.active;
    for (let y = 0; y < buffer.length; y += 1) lines.push(buffer.getLine(y)?.translateToString(true) ?? "");
    term.dispose();
    return sameScreen(lines, await readFormat(client, id, blockId, "text"), snapshot.rows);
  }

  async function settles(handle: BlockHandle, id: string, blockId: string): Promise<void> {
    const deadline = performance.now() + 15_000;
    while (!(await screenMatchesRex(handle, id, blockId))) {
      if (performance.now() > deadline) throw new Error("the mirror's screen never matched Rex's text");
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  it("mirrors a test session, resumes after a drop, and sees the block close", async () => {
    const created = (await client.call("session.create", {
      label: streamLabel,
      initial_windows: [{ window_label: "main", layout: { block: { flavor: SHELL, label: "shell" } } }],
    })) as { session_id: string; initial_windows: Array<{ block_ids: string[] }> };
    const id = created.session_id;
    sessionId = id;
    const blockId = created.initial_windows[0]?.block_ids[0];
    if (!blockId) throw new Error("the new session has no block");

    const handle = manager.acquire(id, blockId);
    await waitFor(() => handle.state().state === "live", "the block to be live", 15_000);

    await client.callBlock(id, blockId, "write", { data: "seq 1 300\n" });
    await waitFor(
      () => handle.mirror.since(handle.mirror.currentEpoch(), 0)?.toString("utf8").includes("300") === true,
      "the numbers in the mirror",
      15_000,
    );
    await settles(handle, id, blockId);

    const epoch = handle.mirror.currentEpoch();
    manager.dropConnection(id, blockId);
    await client.callBlock(id, blockId, "write", { data: "seq 301 400\n" });
    await waitFor(
      () => handle.mirror.since(handle.mirror.currentEpoch(), 0)?.toString("utf8").includes("400") === true,
      "the numbers after the resume",
      15_000,
    );
    expect(handle.mirror.currentEpoch()).toBe(epoch);
    await settles(handle, id, blockId);

    await client.call("session.destroy", { session_id: id });
    sessionId = null;
    await waitFor(() => handle.state().state === "closed", "the stream to end", 15_000);
    expect(handle.state()).toEqual({ state: "closed", reason: "block closed" });
    handle.release();
  });

  it("leaves the same sessions behind", async () => {
    expect(await listSessions(client)).toEqual(before);
  });
});
