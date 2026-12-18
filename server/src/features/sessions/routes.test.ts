import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RexClient, SessionModel } from "../../domain/rex/index.js";
import { cookieOnlyHeaders, ownerHeaders } from "../../testing/access.js";
import { buildTestApp, TEST_VERSION } from "../../testing/buildTestApp.js";
import { FakeError, FakeRex } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";

const KEY = "a1b2c3d4e5f6a7b8c9d0";
const SHELL = "com.superlogical.terminal.shell";

let fake: FakeRex;
let rex: RexClient;
let app: FastifyInstance;
let sessions: Array<{ session_id: string; label: string }>;
let made: Map<string, { session_id: string; initial_windows: Array<{ window_id: string; block_ids: string[] }> }>;

const view = (id: string) => ({
  revision: 1,
  session_id: id,
  label: "work",
  active_window_id: "w2",
  windows: [
    { window_id: "w1", focused_block_id: "b1", layers: [] },
    { window_id: "w2", focused_block_id: "b2", layers: [] },
  ],
});

beforeEach(async () => {
  fake = new FakeRex();
  sessions = [
    { session_id: "s1", label: "work" },
    { session_id: "s2", label: "play" },
  ];
  made = new Map();
  fake.on("session.bootstrap", () => ({ client_id: "c", attach_all: { sessions }, attached_sessions: [] }));
  fake.on("session.attach", (payload) => {
    const id = (payload as { session_id: string }).session_id;
    if (!sessions.some((s) => s.session_id === id)) return new FakeError("session_not_found", "no session", 404);
    return { client_id: "c", view: view(id) };
  });
  fake.on("session.create", (payload) => {
    const key = (payload as { idempotency_key: string }).idempotency_key;
    const earlier = made.get(key);
    if (earlier) return earlier;
    const id = `s${made.size + 10}`;
    const result = { session_id: id, initial_windows: [{ window_id: `w-${id}`, block_ids: [`b-${id}`] }] };
    made.set(key, result);
    sessions.push({ session_id: id, label: (payload as { label?: string }).label ?? "quiet-meadow" });
    return result;
  });
  await fake.listen();
  rex = new RexClient({ socketPath: fake.socketPath, version: TEST_VERSION, backoff: () => 20 });
  const model = new SessionModel(rex);
  rex.start();
  await waitFor(() => model.sessions().length === 2, "the bootstrap");
  app = await buildTestApp({ rex, sessions: model });
});

afterEach(async () => {
  await app.close();
  await fake.stop();
});

function get(url: string, headers = ownerHeaders()): Promise<LightMyRequestResponse> {
  return app.inject({ method: "GET", url, headers });
}

function post(url: string, payload?: object, headers = ownerHeaders()): Promise<LightMyRequestResponse> {
  return payload === undefined
    ? app.inject({ method: "POST", url, headers })
    : app.inject({ method: "POST", url, headers, payload });
}

describe("the session list", () => {
  it("lists Rex's sessions by id and label", async () => {
    const res = await get("/api/sessions");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      sessions: [
        { id: "s1", label: "work" },
        { id: "s2", label: "play" },
      ],
    });
  });

  it("is behind the gate", async () => {
    expect((await get("/api/sessions", cookieOnlyHeaders())).statusCode).toBe(401);
    expect((await post("/api/sessions", { idempotencyKey: KEY }, cookieOnlyHeaders())).statusCode).toBe(401);
  });

  it("answers 503 while Rex is not connected", async () => {
    const down = await buildTestApp();
    const res = await down.inject({ method: "GET", url: "/api/sessions", headers: ownerHeaders() });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: "unavailable" });
    await down.close();
  });
});

describe("making a session", () => {
  it("asks Rex for one window with a shell, with the label and the key, and answers its block", async () => {
    const res = await post("/api/sessions", { label: "oriel-test-a", idempotencyKey: KEY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: "s10", blockId: "b-s10" });
    expect(fake.requests.find((r) => r.method === "session.create")?.payload).toEqual({
      label: "oriel-test-a",
      initial_windows: [{ layout: { block: { flavor: SHELL } } }],
      idempotency_key: KEY,
    });
  });

  it("leaves the label to Rex when none is given, and makes one session for a repeated key", async () => {
    const first = await post("/api/sessions", { label: "  ", idempotencyKey: KEY });
    const again = await post("/api/sessions", { idempotencyKey: KEY });
    expect(first.json()).toEqual(again.json());
    expect(made.size).toBe(1);
    expect(fake.requests.find((r) => r.method === "session.create")?.payload).not.toHaveProperty("label");
  });

  it("refuses a bad body, and passes on Rex's conflict", async () => {
    expect((await post("/api/sessions", { idempotencyKey: "short" })).statusCode).toBe(400);
    fake.on("session.create", () => new FakeError("conflict", "the server has as many sessions as it allows", 409));
    const res = await post("/api/sessions", { idempotencyKey: KEY });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: "conflict", message: "the server has as many sessions as it allows" });
  });
});

describe("opening a session", () => {
  it("attaches and answers the active window's focused block", async () => {
    const attaches = () => fake.requests.filter((r) => r.method === "session.attach").length;
    await waitFor(() => attaches() === 2, "every session attached in the background");
    const res = await post("/api/sessions/s1/attach");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: "s1", label: "work", blockId: "b2" });
    expect(attaches()).toBe(3);
  });

  it("answers 404 for a session Rex doesn't have and 503 while Rex is down", async () => {
    expect((await post("/api/sessions/s9/attach")).statusCode).toBe(404);
    const down = await buildTestApp();
    const res = await down.inject({ method: "POST", url: "/api/sessions/s1/attach", headers: ownerHeaders() });
    expect(res.statusCode).toBe(503);
    await down.close();
  });

  it("is not a GET", async () => {
    expect((await get("/api/sessions/s1/attach")).statusCode).toBe(404);
  });
});
