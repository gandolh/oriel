import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient, type ResetInfo } from "./client.js";
import { RexError } from "./errors.js";
import { SessionModel } from "./sessions.js";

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
