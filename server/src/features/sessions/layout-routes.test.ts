import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RexClient, SessionModel } from "../../domain/rex/index.js";
import { StatusModel } from "../../domain/status/index.js";
import { cookieOnlyHeaders, ownerHeaders } from "../../testing/access.js";
import { buildTestApp, TEST_VERSION } from "../../testing/buildTestApp.js";
import { FakeLayout } from "../../testing/fake-rex-layout.js";
import { FakeError, FakeRex } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";

const KEY = "a1b2c3d4e5f6a7b8c9d0";
const KEY_2 = "b1b2c3d4e5f6a7b8c9d0";
const REX_TEXT = "Rex's own sentence";

let fake: FakeRex;
let layout: FakeLayout;
let status: StatusModel;
let app: FastifyInstance;

/** Each of the eight calls on the session's first window or block, and the Rex method behind it if there is one. */
const CALLS = [
  { path: "windows", body: { idempotencyKey: KEY }, method: "session.new_window" },
  { path: "windows/w1/close", method: "session.close_window" },
  { path: "windows/w1/rename", body: { label: "logs" }, method: "session.set_window_label" },
  { path: "windows/w1/choose" },
  { path: "blocks/b1/split-right", body: { idempotencyKey: KEY }, method: "session.new_split" },
  { path: "blocks/b1/split-down", body: { idempotencyKey: KEY }, method: "session.new_split" },
  { path: "blocks/b1/close", method: "block.close" },
  { path: "blocks/b1/choose" },
];
const REX_CALLS = CALLS.filter((call) => call.method !== undefined);

beforeEach(async () => {
  fake = new FakeRex();
  layout = new FakeLayout(fake, "s1");
  fake.on("session.bootstrap", () => ({
    client_id: "c",
    attach_all: { sessions: [{ session_id: "s1", label: "work" }] },
    attached_sessions: [],
  }));
  fake.on("session.attach", () => ({ client_id: "c", view: layout.view() }));
  await fake.listen();
  const rex = new RexClient({ socketPath: fake.socketPath, version: TEST_VERSION, backoff: () => 20 });
  const sessions = new SessionModel(rex);
  status = new StatusModel(rex, sessions);
  rex.start();
  await waitFor(() => status.windows("s1").length === 1, "the session's first view");
  app = await buildTestApp({ rex, sessions, status });
});

afterEach(async () => {
  await app.close();
  await fake.stop();
});

function post(path: string, payload?: object, headers = ownerHeaders()): Promise<LightMyRequestResponse> {
  const url = `/api/sessions/s1/${path}`;
  return app.inject({ method: "POST", url, headers, ...(payload ? { payload } : {}) });
}

/** A second window, `w2` with the block `b2`, once Oriel has read it. */
async function withSecondWindow(): Promise<void> {
  expect((await post("windows", { idempotencyKey: KEY })).statusCode).toBe(200);
  await waitFor(() => status.windows("s1").length === 2, "the second window in the model");
}

describe("windows", () => {
  it("opens one with a shell and leaves the active window where it was", async () => {
    const res = await post("windows", { idempotencyKey: KEY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ windowId: "w2", blockId: "b2" });
    expect(layout.draw()).toBe("*main[b1]>b1 Window w2[b2]>b2");
  });

  it("opens one window for a repeated key", async () => {
    const first = await post("windows", { idempotencyKey: KEY });
    const again = await post("windows", { idempotencyKey: KEY });
    expect(again.json()).toEqual(first.json());
    expect(layout.draw()).toBe("*main[b1]>b1 Window w2[b2]>b2");
  });

  it("closes the one it is asked to close", async () => {
    await withSecondWindow();
    const res = await post("windows/w1/close");
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(layout.draw()).toBe("*Window w2[b2]>b2");
  });

  it("renames one, and an empty label gives it Rex's name back", async () => {
    expect((await post("windows/w1/rename", { label: "  logs " })).statusCode).toBe(204);
    expect(layout.draw()).toBe("*logs[b1]>b1");
    expect((await post("windows/w1/rename", { label: "" })).statusCode).toBe(204);
    expect(layout.draw()).toBe("*Window w1[b1]>b1");
  });

  it("refuses a body it can't use and changes nothing", async () => {
    expect((await post("windows/w1/rename", { label: "a\u0007b" })).statusCode).toBe(400);
    expect((await post("windows/w1/rename", {})).statusCode).toBe(400);
    expect((await post("windows", { idempotencyKey: "short" })).statusCode).toBe(400);
    expect((await post("blocks/b1/split-right", {})).statusCode).toBe(400);
    expect(layout.draw()).toBe("*main[b1]>b1");
  });
});

describe("blocks", () => {
  it("splits one to the right and down, with the new shell after it and the focus where it was", async () => {
    const right = await post("blocks/b1/split-right", { idempotencyKey: KEY });
    expect(right.statusCode).toBe(200);
    expect(right.json()).toEqual({ blockId: "b2" });
    expect(layout.draw()).toBe("*main[(b1 | b2)]>b1");
    const down = await post("blocks/b2/split-down", { idempotencyKey: KEY_2 });
    expect(down.json()).toEqual({ blockId: "b3" });
    expect(layout.draw()).toBe("*main[(b1 | (b2 / b3))]>b1");
  });

  it("splits once for a repeated key", async () => {
    await post("blocks/b1/split-down", { idempotencyKey: KEY });
    const again = await post("blocks/b1/split-down", { idempotencyKey: KEY });
    expect(again.json()).toEqual({ blockId: "b2" });
    expect(layout.draw()).toBe("*main[(b1 / b2)]>b1");
  });

  it("closes one, and its window with it when it was the only block there", async () => {
    await withSecondWindow();
    await post("blocks/b2/split-right", { idempotencyKey: KEY_2 });
    expect((await post("blocks/b2/close")).statusCode).toBe(204);
    expect(layout.draw()).toBe("*main[b1]>b1 Window w2[b3]>b3");
    expect((await post("blocks/b3/close")).statusCode).toBe(204);
    expect(layout.draw()).toBe("*main[b1]>b1");
  });
});

describe("the last window of a session", () => {
  it("isn't closed", async () => {
    const res = await post("windows/w1/close");
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "last_window" });
    expect(layout.draw()).toBe("*main[b1]>b1");
  });

  it("isn't closed through its last block either", async () => {
    await post("blocks/b1/split-right", { idempotencyKey: KEY });
    expect((await post("blocks/b1/close")).statusCode).toBe(204);
    const res = await post("blocks/b2/close");
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "last_window" });
    expect(layout.draw()).toBe("*main[b2]>b2");
  });

  it("stays when both windows are closed at once, by window or by block", async () => {
    await withSecondWindow();
    const byWindow = await Promise.all([post("windows/w1/close"), post("windows/w2/close")]);
    expect(byWindow.map((res) => res.statusCode)).toEqual([204, 409]);
    expect(layout.draw()).toBe("*Window w2[b2]>b2");
    await post("windows", { idempotencyKey: KEY_2 });
    const mixed = await Promise.all([post("blocks/b2/close"), post("windows/w3/close")]);
    expect(mixed.map((res) => res.statusCode)).toEqual([204, 409]);
    expect(layout.draw()).toBe("*Window w3[b3]>b3");
  });

  it("doesn't hold up the next close when one fails", async () => {
    await withSecondWindow();
    const both = await Promise.all([post("windows/w9/close"), post("windows/w2/close")]);
    expect(both.map((res) => res.statusCode)).toEqual([404, 204]);
  });
});

describe("choosing", () => {
  it("answers the block to view and asks Rex for nothing", async () => {
    await withSecondWindow();
    await post("blocks/b2/split-right", { idempotencyKey: KEY_2 });
    await waitFor(() => status.windows("s1")[1]?.layout?.type === "split", "the split in the model");
    const before = layout.draw();
    const asked = fake.requests.length;
    const window = await post("windows/w2/choose");
    expect(window.statusCode).toBe(200);
    expect(window.json()).toEqual({ windowId: "w2", blockId: "b2" });
    const block = await post("blocks/b3/choose");
    expect(block.json()).toEqual({ windowId: "w2", blockId: "b3" });
    expect(fake.requests.slice(asked)).toEqual([]);
    expect(layout.draw()).toBe(before);
  });

  it("answers 404 for a window or a block the session doesn't have", async () => {
    for (const path of ["windows/w9/choose", "blocks/b9/choose"]) {
      const res = await post(path);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ code: "not_found" });
    }
  });
});

describe("a refusal", () => {
  it.each(REX_CALLS)("from Rex reaches the page as a code: $path", async ({ path, body, method }) => {
    const refusals: Array<[rex: string, status: number, code: string]> = [
      ["session_not_found", 404, "not_found"],
      ["not_found", 404, "not_found"],
      ["conflict", 409, "conflict"],
      ["internal", 500, "internal"],
      ["a_code_of_a_later_rex", 500, "internal"],
    ];
    await withSecondWindow();
    for (const [rexCode, statusCode, code] of refusals) {
      fake.on(String(method), () => new FakeError(rexCode, REX_TEXT, 400));
      const res = await post(path, body);
      expect([rexCode, res.statusCode, res.json<{ code: string }>().code]).toEqual([rexCode, statusCode, code]);
      expect(res.body).not.toContain(REX_TEXT);
    }
  });

  it("of an id Rex can't read is a bad request, not the last window", async () => {
    fake.on("block.close", () => new FakeError("bad_request", REX_TEXT, 400));
    const res = await post("blocks/nonsense/close");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "bad_request" });
    expect(res.body).not.toContain(REX_TEXT);
  });

  it("is an error when Rex answers a new window without a block", async () => {
    fake.on("session.new_window", () => ({ window_id: "w2", block_ids: [], revision: 2 }));
    expect((await post("windows", { idempotencyKey: KEY })).statusCode).toBe(500);
  });
});

describe("the gate", () => {
  it.each(CALLS)("holds $path", async ({ path, body }) => {
    const { origin: _origin, ...noOrigin } = ownerHeaders();
    expect((await post(path, body, cookieOnlyHeaders())).statusCode).toBe(401);
    expect((await post(path, body, noOrigin)).statusCode).toBe(403);
    const get = await app.inject({ method: "GET", url: `/api/sessions/s1/${path}`, headers: ownerHeaders() });
    expect(get.statusCode).toBe(404);
    expect(layout.draw()).toBe("*main[b1]>b1");
  });

  it.each(CALLS)("answers 503 for $path while Rex is down", async ({ path, body }) => {
    const down = await buildTestApp();
    const url = `/api/sessions/s1/${path}`;
    const res = await down.inject({
      method: "POST",
      url,
      headers: ownerHeaders(),
      ...(body ? { payload: body } : {}),
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: "unavailable" });
    await down.close();
  });
});
