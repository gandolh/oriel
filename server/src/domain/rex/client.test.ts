import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeError, FakeRex, WithSeq } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient, type ResetInfo } from "./client.js";
import { RexCallNotSent, RexCallOutcomeUnknown, RexDisconnected, RexError } from "./errors.js";
import type { RexEvent, RexLogger } from "./types.js";

let fake: FakeRex;
let client: RexClient | null;
let logs: string[];

const logger: RexLogger = {
  debug: (m) => logs.push(m),
  info: (m) => logs.push(m),
  warn: (m) => logs.push(m),
  error: (m) => logs.push(m),
};

beforeEach(() => {
  fake = new FakeRex();
  client = null;
  logs = [];
});

afterEach(async () => {
  client?.close();
  await fake.stop();
});

function makeClient(): RexClient {
  client = new RexClient({ socketPath: fake.socketPath, version: "9.9.9", logger, backoff: () => 20 });
  return client;
}

async function ready(): Promise<RexClient> {
  await fake.listen();
  const c = makeClient();
  c.start();
  await waitFor(() => c.getStatus().state === "ready", "ready");
  return c;
}

describe("connecting", () => {
  it("says hello as Oriel at revision 31 and reports ready", async () => {
    const c = await ready();
    expect(fake.latest().hello).toMatchObject({
      type: "hello",
      api_revision: 31,
      client: { kind: "app", platform: "web", name: "Oriel", version: "9.9.9" },
    });
    expect(fake.latest().hello["reconnect_token"]).toBeUndefined();
    expect(c.getStatus()).toEqual({ state: "ready", apiRevision: 31 });
  });

  it("reaches ready once a missing socket appears", async () => {
    await fake.reserve();
    const states: string[] = [];
    const c = makeClient();
    c.onState((s) => states.push(s.state));
    c.start();
    await waitFor(() => c.getStatus().state === "rex-down", "rex-down");
    expect(c.getStatus().lastError).toBe("ENOENT");
    await fake.listen();
    await waitFor(() => c.getStatus().state === "ready", "ready");
    expect(states).toContain("rex-down");
  });

  it("stops retrying when Rex shares no API revision", async () => {
    await fake.listen();
    fake.closeNextHelloWith(1008, "no common API revision: update Oriel");
    const c = makeClient();
    c.start();
    await waitFor(() => c.getStatus().state === "incompatible", "incompatible");
    expect(c.getStatus().lastError).toBe("no common API revision: update Oriel");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fake.helloCount).toBe(1);
  });
});

describe("calls", () => {
  it("returns the payload and the response seq", async () => {
    const c = await ready();
    fake.on("session.list", (_p, { connection }) => {
      connection.push({ type: "keymap_changed" });
      return new WithSeq({ sessions: [] }, 1);
    });
    const response = await c.request("session.list");
    expect(response).toEqual({ payload: { sessions: [] }, seq: 1 });
  });

  it("maps an error response to RexError with Rex's code, message and status", async () => {
    const c = await ready();
    fake.on("session.view", () => new FakeError("session_not_found", "no such session", 404));
    const err = await c.call("session.view", { session_id: "x" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RexError);
    expect(err).toMatchObject({ code: "session_not_found", message: "no such session", status: 404 });
  });

  it("calls a block method under the terminal creator's name", async () => {
    const c = await ready();
    fake.on("com.superlogical.terminal.format", (p) => ({ echoed: p }));
    await c.callBlock("s1", "b1", "format", { format: "vt" });
    expect(fake.requests.at(-1)).toEqual({
      method: "com.superlogical.terminal.format",
      payload: { session_id: "s1", block_id: "b1", args: { format: "vt" } },
    });
  });

  it("fails an over-limit call locally without sending it", async () => {
    fake = new FakeRex({ maxMessageBytes: 65_536 });
    const c = await ready();
    const err = await c.call("com.superlogical.terminal.write", { text: "x".repeat(70_000) }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RexError);
    expect(err).toMatchObject({ code: "request_too_large" });
    expect(fake.requests).toHaveLength(0);
  });

  it("fails a call in flight when the connection drops, and does not retry it", async () => {
    const c = await ready();
    fake.on("session.create", () => new Promise(() => undefined));
    const pending = c.call("session.create", {}).catch((e: unknown) => e);
    await waitFor(() => fake.requests.length === 1, "the request");
    fake.drop();
    const err = await pending;
    expect(err).toBeInstanceOf(RexCallOutcomeUnknown);
    expect(err).toBeInstanceOf(RexDisconnected);
    await waitFor(() => c.getStatus().state === "ready", "ready again");
    expect(fake.requests.filter((r) => r.method === "session.create")).toHaveLength(1);
  });

  it("fails a call in flight when the client is closed, as one Rex may have run", async () => {
    const c = await ready();
    fake.on("session.create", () => new Promise(() => undefined));
    const pending = c.call("session.create", {}).catch((e: unknown) => e);
    await waitFor(() => fake.requests.length === 1, "the request");
    c.close();
    expect(await pending).toBeInstanceOf(RexCallOutcomeUnknown);
  });

  it("fails a call made while the connection is down", async () => {
    await fake.reserve();
    const c = makeClient();
    const err = await c.call("session.list").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RexCallNotSent);
    expect(err).toBeInstanceOf(RexDisconnected);
  });

  it("fails a call made after the client is closed without sending it", async () => {
    const c = await ready();
    c.close();
    await expect(c.call("session.list")).rejects.toBeInstanceOf(RexCallNotSent);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("events", () => {
  it("unwraps session_event and skips message types it does not know", async () => {
    const c = await ready();
    const events: RexEvent[] = [];
    c.onEvent((e) => events.push(e));
    const connection = fake.latest();
    connection.sendRaw({ type: "future_message", payload: {} });
    connection.pushSessionEvent("session:1", { type: "block_created", payload: { block_id: "b" } });
    connection.push({ type: "session_created", payload: { session: { session_id: "s", label: "l" } } });
    await waitFor(() => events.length === 2, "two events");
    expect(events[0]).toEqual({ seq: 1, sessionId: "session:1", type: "block_created", payload: { block_id: "b" } });
    expect(events[1]).toMatchObject({ seq: 2, sessionId: null, type: "session_created" });
  });

  it("holds events until a state response, drops those it covers and delivers the rest after it", async () => {
    const c = await ready();
    const order: string[] = [];
    c.onEvent((e) => order.push(`event ${e.seq}`));
    fake.on("session.attach", (_p, { connection }) => {
      connection.pushSessionEvent("session:1", { type: "a" });
      connection.pushSessionEvent("session:1", { type: "b" });
      connection.pushSessionEvent("session:2", { type: "other" });
      return new WithSeq({ view: {} }, 2);
    });
    await c.call(
      "session.attach",
      { session_id: "session:1" },
      {
        stateRead: {
          covers: (e) => e.sessionId === "session:1",
          apply: () => order.push("apply"),
        },
      },
    );
    await waitFor(() => order.length >= 2, "delivery");
    expect(order).toEqual(["apply", "event 3"]);
  });

  it("refuses call, perform and prompt requests, and ignores a prompt's end", async () => {
    const c = await ready();
    fake.on("client.reply", () => ({}));
    const connection = fake.latest();
    connection.push({ type: "client_call_requested", payload: { call_id: "c1", server: "x", method: "m" } });
    connection.push({ type: "client_perform_requested", payload: { call_id: "p1", action: "a" } });
    connection.push({ type: "client_prompt_requested", payload: { call_id: "q1", prompt: {} } });
    connection.push({ type: "client_prompt_ended", payload: { call_id: "q1", reason: "answered" } });
    await waitFor(() => fake.requests.length >= 3, "three replies");
    await new Promise((resolve) => setTimeout(resolve, 50));
    const replies = fake.requests.filter((r) => r.method === "client.reply");
    expect(replies.map((r) => (r.payload as { call_id: string }).call_id).sort()).toEqual(["c1", "p1", "q1"]);
    for (const reply of replies) {
      expect(reply.payload).toMatchObject({ error: { code: "not_supported" } });
    }
    expect(fake.requests).toHaveLength(3);
    expect(c.getStatus().state).toBe("ready");
  });
});

describe("reconnecting", () => {
  async function dropAndResume(forget: boolean): Promise<{ resets: ResetInfo[]; firstToken: string }> {
    const c = await ready();
    const resets: ResetInfo[] = [];
    c.onReset((r) => resets.push(r));
    const firstToken = fake.tokens[0] ?? "";
    if (forget) fake.forgetClients();
    fake.drop();
    await waitFor(() => resets.length === 1, "a reset");
    return { resets, firstToken };
  }

  it("reconnects with the last token and emits a reset with resumed true", async () => {
    const { resets, firstToken } = await dropAndResume(false);
    expect(fake.latest().hello["reconnect_token"]).toBe(firstToken);
    expect(resets).toEqual([{ resumed: true }]);
  });

  it("emits a reset with resumed false when Rex does not know the token", async () => {
    const { resets, firstToken } = await dropAndResume(true);
    expect(fake.latest().hello["reconnect_token"]).toBe(firstToken);
    expect(resets).toEqual([{ resumed: false }]);
  });

  it("forgets its reconnect token when a welcome gives none", async () => {
    const c = await ready();
    const resets: ResetInfo[] = [];
    c.onReset((r) => resets.push(r));
    fake.welcomeNextWithoutClient();
    fake.drop();
    await waitFor(() => resets.length === 1, "a reset after a welcome without a client");
    fake.drop();
    await waitFor(() => resets.length === 2, "a reset after the next welcome");
    expect(fake.helloCount).toBe(3);
    expect(fake.latest().hello["reconnect_token"]).toBeUndefined();
    expect(resets).toEqual([{ resumed: false }, { resumed: false }]);
  });

  it("reconnects after Rex closes for an event backlog", async () => {
    const c = await ready();
    const resets: ResetInfo[] = [];
    c.onReset((r) => resets.push(r));
    fake.closeWith(1008, "event backlog exceeded");
    await waitFor(() => resets.length === 1, "a reset");
    expect(c.getStatus().state).toBe("ready");
  });

  it("goes to rex-down and back when Rex stops and returns", async () => {
    const c = await ready();
    await fake.halt();
    await waitFor(() => c.getStatus().state === "rex-down", "rex-down");
    await fake.listen();
    await waitFor(() => c.getStatus().state === "ready", "ready again");
    expect(c.getStatus().state).toBe("ready");
  });

  it("does not reconnect after close()", async () => {
    const c = await ready();
    c.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.helloCount).toBe(1);
  });
});

describe("logging", () => {
  it("never writes a reconnect token to a log line", async () => {
    const c = await ready();
    fake.on("session.list", () => ({ sessions: [] }));
    await c.call("session.list");
    fake.drop();
    await waitFor(() => fake.helloCount === 2, "the second hello");
    await waitFor(() => c.getStatus().state === "ready", "ready again");
    expect(fake.tokens.length).toBeGreaterThanOrEqual(2);
    expect(logs.length).toBeGreaterThan(0);
    for (const token of fake.tokens) {
      for (const line of logs) expect(line).not.toContain(token);
    }
  });
});
