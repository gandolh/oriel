import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { StreamsManager } from "../../domain/mirror/index.js";
import { RexClient, RexError, SessionModel } from "../../domain/rex/index.js";
import { StatusModel } from "../../domain/status/index.js";
import { listenOnHosts } from "../../listen.js";
import { ownerHeaders } from "../../testing/access.js";
import { TEST_PORT, TEST_SECRET, TEST_VERSION } from "../../testing/buildTestApp.js";
import { openEvents, type TestEvents } from "../../testing/events-client.js";
import { testGhostty } from "../../testing/ghostty.js";
import { testBinders } from "../../testing/listenTestApp.js";
import { waitFor } from "../../testing/waitFor.js";

const runtimeDir = process.env["XDG_RUNTIME_DIR"] ?? join("/run/user", String(process.getuid?.() ?? 1000));
const socketPath = process.env["REX_SOCKET"] ?? join(runtimeDir, "rex", "server.sock");
const label = `oriel-test-${randomBytes(4).toString("hex")}`;
const SHELL = "com.superlogical.terminal.shell";

/** A shell `printf` of a program's OSC 7501 report, as Claude Code writes it. */
function report(fields: string): string {
  return `printf '\\033]7501;${fields}\\033\\\\'`;
}

const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

describe("session status from the real Rex through the events socket", () => {
  let client: RexClient;
  let app: FastifyInstance | null = null;
  let port = 0;
  let sessionId: string | null = null;
  let events: TestEvents | null = null;

  beforeAll(async () => {
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    // Built before the client starts, so the model bootstraps and hears of new sessions.
    const sessions = new SessionModel(client);
    const status = new StatusModel(client, sessions);
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    app = await buildApp({
      config: { version: TEST_VERSION, publicPort: TEST_PORT },
      secret: TEST_SECRET,
      webDist: "/nonexistent-web-dist",
      rex: client,
      sessions,
      streams: new StreamsManager({ client, ghostty: testGhostty(), sessions, socketPath }),
      status,
    });
    port = await listenOnHosts(app, ["127.0.0.1"], 0, testBinders(app));
  });

  afterAll(async () => {
    try {
      events?.socket.terminate();
      if (sessionId) {
        // Rex destroys only a session this connection has attached.
        await client.call("session.attach", { session_id: sessionId }).catch(() => undefined);
        await client.call("session.destroy", { session_id: sessionId }).catch((err: unknown) => {
          if (!(err instanceof RexError && err.code === "session_not_found")) throw err;
        });
      }
      await app?.close();
    } finally {
      client.close();
    }
  });

  it("pushes a test session's working, blocked and done, its title, and seen", async () => {
    const socket = await openEvents(port);
    events = socket;
    await waitFor(() => socket.messages.some((m) => m.type === "sessions"), "the first list", 10_000);
    expect(socket.messages[0]).toEqual({ type: "rex", state: "ready" });

    const created = (await client.call("session.create", {
      label,
      initial_windows: [{ window_label: "main", layout: { block: { flavor: SHELL, label: "shell" } } }],
    })) as { session_id: string; initial_windows: Array<{ block_ids: string[] }> };
    const id = created.session_id;
    sessionId = id;
    const blockId = created.initial_windows[0]?.block_ids[0];
    if (!blockId) throw new Error("the new session has no block");
    const mine = () => socket.sessions().find((s) => s.id === id);
    await waitFor(() => mine()?.label === label, "the new session in the list", 10_000);
    expect(mine()).toMatchObject({ state: "idle", unseen: false });

    const heard = () =>
      socket.messages.flatMap((m) => (m.type === "session" && m.session.id === id ? [m.session] : []));
    const command = [
      `printf '\\033]2;oriel title\\007'`,
      report("state=working:app=oriel-test:progress=40"),
      "sleep 1",
      report(`state=blocked:app=oriel-test:kind=permission:msg=${base64("May I run rm?")}`),
      "sleep 1",
      report("state=done:app=oriel-test"),
    ].join("; ");
    await new Promise((resolve) => setTimeout(resolve, 500));
    await client.callBlock(id, blockId, "write", { data: `${command}\r` });

    await waitFor(() => mine()?.state === "done", "done", 15_000);
    const states = heard().map((s) => s.state);
    expect(states).toContain("working");
    expect(states).toContain("blocked");
    expect(heard().find((s) => s.state === "working")).toMatchObject({ app: "oriel-test", progress: 40 });
    expect(heard().find((s) => s.state === "blocked")).toMatchObject({ kind: "permission", msg: "May I run rm?" });
    expect(mine()).toMatchObject({ state: "done", unseen: true, focusedTitle: "oriel title", app: "oriel-test" });

    const seen = await app?.inject({ method: "POST", url: `/api/sessions/${id}/seen`, headers: ownerHeaders() });
    expect(seen?.statusCode).toBe(200);
    await waitFor(() => mine()?.unseen === false, "seen on the socket", 5_000);

    await client.call("session.destroy", { session_id: id });
    sessionId = null;
    await waitFor(() => mine() === undefined, "the session gone from the list", 10_000);
  });
});
