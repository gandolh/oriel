import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../app.js";
import { StreamsManager } from "../../domain/mirror/index.js";
import { RexClient, RexError, SessionModel } from "../../domain/rex/index.js";
import { StatusModel } from "../../domain/status/index.js";
import { ownerHeaders } from "../../testing/access.js";
import { TEST_CONFIG, TEST_SECRET } from "../../testing/buildTestApp.js";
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
  let root: string;

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "oriel-live-folders-")));
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    model = new SessionModel(client);
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    before = await listSessions(client);
    app = await buildApp({
      config: { ...TEST_CONFIG, foldersFile: join(root, "folders") },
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
      rmSync(root, { recursive: true, force: true });
    }
  });

  const inject = (method: "GET" | "POST", url: string, payload?: object) =>
    payload === undefined
      ? app.inject({ method, url, headers: ownerHeaders() })
      : app.inject({ method, url, headers: ownerHeaders(), payload });

  it("makes a session once for a repeated key, lists it and opens its shell", async () => {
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

  it("starts a folder's first shell, its new tab and its new pane in the folder", async () => {
    const name = `${label} folder`;
    const directory = join(root, name);
    mkdirSync(directory);
    writeFileSync(join(root, "folders"), `# invented\n${directory}\n`);
    const key = () => ({ idempotencyKey: randomBytes(16).toString("hex") });

    const made = await inject("POST", "/api/sessions", { folder: { place: 0, name }, ...key() });
    expect(made.statusCode).toBe(200);
    const { id, blockId: first } = made.json<{ id: string; blockId: string }>();
    sessionId = id;
    await waitFor(() => model.sessions().some((s) => s.session_id === id), "the new session in the model");
    expect((await inject("GET", "/api/folders")).json()).toEqual({
      folders: [{ name, path: directory, exists: true, taken: false, sessionId: id }],
    });

    const session = `/api/sessions/${encodeURIComponent(id)}`;
    const tab = (await inject("POST", `${session}/windows`, key())).json<{ blockId: string }>().blockId;
    const split = `${session}/blocks/${encodeURIComponent(tab)}/split-right`;
    const pane = (await inject("POST", split, key())).json<{ blockId: string }>().blockId;
    for (const blockId of [first, tab, pane]) {
      await vi.waitFor(async () => {
        const process = await client.call("com.superlogical.terminal.process", { session_id: id, block_id: blockId });
        expect(process).toMatchObject({ child: { cwd: directory } });
      }, 10_000);
    }

    await client.call("session.destroy", { session_id: id });
    sessionId = null;
  });

  it("leaves the same sessions behind", async () => {
    expect(await listSessions(client)).toEqual(before);
  });
});
