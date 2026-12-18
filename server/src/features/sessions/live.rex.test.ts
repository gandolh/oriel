import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { StreamsManager } from "../../domain/mirror/index.js";
import { RexClient, RexError, SessionModel } from "../../domain/rex/index.js";
import { StatusModel } from "../../domain/status/index.js";
import { ownerHeaders } from "../../testing/access.js";
import { TEST_PORT, TEST_SECRET, TEST_VERSION } from "../../testing/buildTestApp.js";
import { waitFor } from "../../testing/waitFor.js";
import { testGhostty } from "../../testing/ghostty.js";

const runtimeDir = process.env["XDG_RUNTIME_DIR"] ?? join("/run/user", String(process.getuid?.() ?? 1000));
const socketPath = process.env["REX_SOCKET"] ?? join(runtimeDir, "rex", "server.sock");
const label = `oriel-test-${randomBytes(4).toString("hex")}`;

async function listSessions(client: RexClient): Promise<string[]> {
  const result = (await client.call("session.list")) as {
    sessions: Array<{ session_id: string; label: string }> | null;
  };
  return (result.sessions ?? []).map((s) => `${s.session_id} ${s.label}`).sort();
}

describe("the sessions routes against the real Rex", () => {
  let client: RexClient;
  let model: SessionModel;
  let app: FastifyInstance;
  let sessionId: string | null = null;
  let before: string[] = [];

  beforeAll(async () => {
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    model = new SessionModel(client);
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    before = await listSessions(client);
    app = await buildApp({
      config: { version: TEST_VERSION, publicPort: TEST_PORT },
      secret: TEST_SECRET,
      webDist: "/nonexistent-web-dist",
      rex: client,
      sessions: model,
      streams: new StreamsManager({ client, ghostty: testGhostty(), sessions: model, socketPath }),
      status: new StatusModel(client, model),
    });
  });

  afterAll(async () => {
    try {
      await app.close();
      if (sessionId) {
        await client.call("session.destroy", { session_id: sessionId }).catch((err: unknown) => {
          if (!(err instanceof RexError && err.code === "session_not_found")) throw err;
        });
      }
    } finally {
      client.close();
    }
  });

  it("makes a session once for a repeated key, lists it and opens its shell", async () => {
    const inject = (method: "GET" | "POST", url: string, payload?: object) =>
      payload === undefined
        ? app.inject({ method, url, headers: ownerHeaders() })
        : app.inject({ method, url, headers: ownerHeaders(), payload });
    const idempotencyKey = randomBytes(16).toString("hex");
    const made = await inject("POST", "/api/sessions", { label, idempotencyKey });
    expect(made.statusCode).toBe(200);
    const { id, blockId } = made.json<{ id: string; blockId: string }>();
    sessionId = id;
    const again = await inject("POST", "/api/sessions", { label, idempotencyKey });
    expect(again.json()).toEqual({ id, blockId });

    await waitFor(() => model.sessions().some((s) => s.session_id === id), "the new session in the model");
    const listed = (await inject("GET", "/api/sessions")).json<{ sessions: Array<{ id: string; label: string }> }>();
    expect(listed.sessions.filter((s) => s.label === label)).toEqual([{ id, label }]);

    const opened = await inject("POST", `/api/sessions/${encodeURIComponent(id)}/attach`);
    expect(opened.json()).toEqual({ id, label, blockId });

    await client.call("session.destroy", { session_id: id });
    sessionId = null;
    await waitFor(() => !model.sessions().some((s) => s.session_id === id), "the session gone from the model");
    expect((await inject("POST", `/api/sessions/${encodeURIComponent(id)}/attach`)).statusCode).toBe(404);
  });

  it("leaves the same sessions behind", async () => {
    expect(await listSessions(client)).toEqual(before);
  });
});
