import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeError, FakeRex } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient } from "./client.js";
import { SessionModel } from "./sessions.js";

let fake: FakeRex;
let client: RexClient;
let model: SessionModel;
let revision: number;
let sessions: Array<{ session_id: string; label: string }>;
let viewReads: number;
let retryMs: number;

const summary = (id: string, label: string) => ({ session_id: id, label });
const view = (id: string, rev: number) => ({
  revision: rev,
  session_id: id,
  label: "x",
  windows: [
    { window_id: "w1", layers: [{ layer_id: "l1", kind: "tiled", bounds: [0, 0, 1, 1], layout: null, blocks: [] }] },
  ],
});

function bootstrapReply(payload: unknown): unknown {
  const ids = (payload as { attach_session_ids: string[] }).attach_session_ids;
  return {
    client_id: "c",
    attach_all: { sessions },
    attached_sessions: ids
      .filter((id) => sessions.some((s) => s.session_id === id))
      .map((id) => ({ session: summary(id, "x"), view: view(id, revision) })),
  };
}

beforeEach(async () => {
  fake = new FakeRex();
  revision = 1;
  viewReads = 0;
  retryMs = 20;
  sessions = [summary("s1", "one"), summary("s2", "two")];
  fake.on("session.bootstrap", bootstrapReply);
  fake.on("session.list", () => ({ sessions }));
  fake.on("session.attach", (payload) => ({
    client_id: "c",
    view: view((payload as { session_id: string }).session_id, revision),
  }));
  fake.on("session.view", (payload) => {
    viewReads += 1;
    return view((payload as { session_id: string }).session_id, revision);
  });
  await fake.listen();
  client = new RexClient({ socketPath: fake.socketPath, version: "0", backoff: () => 20 });
  model = new SessionModel(client, undefined, { backoff: () => retryMs });
  client.start();
  await waitFor(() => model.sessions().length === 2, "the session list");
  await waitFor(() => model.isAttached("s1") && model.isAttached("s2"), "every session attached");
});

afterEach(async () => {
  client.close();
  await fake.stop();
});

describe("the session list", () => {
  it("bootstraps with all events, then attaches every session it lists, read only", () => {
    expect(fake.requests[0]).toEqual({
      method: "session.bootstrap",
      payload: { event_scope: "all", attach_session_ids: [] },
    });
    const calls = fake.requests.slice(1).map((r) => [r.method, r.payload]);
    expect(calls).toEqual([
      ["session.attach", { session_id: "s1" }],
      ["session.attach", { session_id: "s2" }],
    ]);
    expect(model.view("s2")?.windows?.[0]?.window_id).toBe("w1");
  });

  it("attaches a session as soon as it is created, and none it already holds", async () => {
    fake.latest().push({ type: "session_created", payload: { session: summary("s3", "three") } });
    await waitFor(() => model.isAttached("s3"), "s3 attached");
    fake.latest().pushSessionEvent("s3", { type: "session_label_changed", payload: { label: "tres" } });
    await waitFor(() => model.sessions().at(2)?.label === "tres", "label");
    const attaches = fake.requests.filter((r) => r.method === "session.attach").map((r) => r.payload);
    expect(attaches).toEqual([{ session_id: "s1" }, { session_id: "s2" }, { session_id: "s3" }]);
  });

  it("tries attaching again after a failure, and gives up on a session that is gone", async () => {
    let failures = 1;
    fake.on("session.attach", (payload) => {
      const id = (payload as { session_id: string }).session_id;
      if (id === "s4") return new FakeError("session_not_found", "no such session", 404);
      if (failures-- > 0) return new FakeError("timeout", "the attach timed out", 504);
      return { client_id: "c", view: view(id, revision) };
    });
    const before = fake.requests.length;
    fake.latest().push({ type: "session_created", payload: { session: summary("s3", "three") } });
    fake.latest().push({ type: "session_created", payload: { session: summary("s4", "four") } });
    await waitFor(() => model.isAttached("s3"), "s3 attached on the second try");
    await new Promise((resolve) => setTimeout(resolve, 80));
    const attaches = fake.requests.slice(before).map((r) => (r.payload as { session_id: string }).session_id);
    expect(attaches.filter((id) => id === "s3")).toHaveLength(2);
    expect(attaches.filter((id) => id === "s4")).toHaveLength(1);
    expect(model.isAttached("s4")).toBe(false);
  });

  it("follows created, label changed, and destroyed", async () => {
    const connection = fake.latest();
    const seen: number[] = [];
    model.onSessionsChanged((list) => seen.push(list.length));
    connection.push({ type: "session_created", payload: { session: summary("s3", "three") } });
    await waitFor(() => model.sessions().length === 3, "created");
    connection.pushSessionEvent("s3", { type: "session_label_changed", payload: { label: "tres" } });
    await waitFor(() => model.sessions().at(2)?.label === "tres", "label");
    connection.push({ type: "session_destroyed", payload: { session_id: "s3" } });
    await waitFor(() => model.sessions().length === 2, "destroyed");
    expect(seen).toEqual([3, 3, 2]);
  });

  it("re-reads the list when a session moves", async () => {
    sessions = [summary("s2", "two"), summary("s1", "one")];
    fake.latest().push({ type: "session_moved", payload: { session_id: "s2" } });
    await waitFor(() => model.sessions().at(0)?.session_id === "s2", "the new order");
    expect(model.sessions().map((s) => s.session_id)).toEqual(["s2", "s1"]);
  });
});

describe("views", () => {
  it("keeps the view of an attached session", async () => {
    const attached = await model.attach("s1");
    expect(attached.revision).toBe(1);
    expect(model.view("s1")?.windows?.[0]?.window_id).toBe("w1");
  });

  it("reads again for a higher revision and coalesces a burst into few reads", async () => {
    await model.attach("s1");
    const changes: number[] = [];
    model.onViewChanged(({ view: v }) => changes.push(v?.revision ?? -1));
    revision = 5;
    const connection = fake.latest();
    for (const rev of [2, 3, 4, 5])
      connection.pushSessionEvent("s1", { type: "session_view_changed", payload: { revision: rev } });
    await waitFor(() => model.view("s1")?.revision === 5, "revision 5");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(viewReads).toBeLessThanOrEqual(2);
    expect(changes.at(-1)).toBe(5);
  });

  it("ignores a view change at or below the revision it holds", async () => {
    await model.attach("s1");
    fake.latest().pushSessionEvent("s1", { type: "session_view_changed", payload: { revision: 1 } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(viewReads).toBe(0);
  });

  it("drops the view of a destroyed session", async () => {
    await model.attach("s1");
    fake.latest().push({ type: "session_destroyed", payload: { session_id: "s1" } });
    await waitFor(() => model.view("s1") === undefined, "view gone");
    expect(model.isAttached("s1")).toBe(false);
  });
});

describe("after a reset", () => {
  it("bootstraps again with the attached sessions when Rex starts a new client", async () => {
    await model.attach("s1");
    revision = 7;
    fake.forgetClients();
    fake.drop();
    await waitFor(() => model.view("s1")?.revision === 7, "the new view");
    const last = fake.requests.filter((r) => r.method === "session.bootstrap").at(-1);
    expect(last?.payload).toEqual({ event_scope: "all", attach_session_ids: ["s1", "s2"] });
  });

  it("reads the list and each attached view when the client resumes, attaching only a session that is new", async () => {
    revision = 9;
    sessions = [summary("s1", "one"), summary("s4", "four")];
    const attachesBefore = fake.requests.filter((r) => r.method === "session.attach").length;
    fake.drop();
    await waitFor(() => model.view("s1")?.revision === 9 && model.isAttached("s4"), "the new view and s4");
    expect(model.sessions().map((s) => s.session_id)).toEqual(["s1", "s4"]);
    const attaches = fake.requests.filter((r) => r.method === "session.attach").slice(attachesBefore);
    expect(attaches.map((r) => r.payload)).toEqual([{ session_id: "s4" }]);
    expect(fake.requests.filter((r) => r.method === "session.bootstrap")).toHaveLength(1);
  });

  for (const [kind, failure] of [
    ["a Rex error", new FakeError("timeout", "the bootstrap timed out", 504)],
    ["a payload it cannot read", { attach_all: "not a list" }],
  ] as const) {
    it(`bootstraps again after ${kind}, until it reads the state`, async () => {
      await model.attach("s1");
      let failures = 1;
      fake.on("session.bootstrap", (payload) => (failures-- > 0 ? failure : bootstrapReply(payload)));
      revision = 4;
      sessions = [summary("s1", "one"), summary("s5", "five")];
      fake.forgetClients();
      fake.drop();
      await waitFor(() => model.sessions().at(1)?.session_id === "s5", "the list after a second bootstrap");
      await waitFor(() => model.view("s1")?.revision === 4, "the view after a second bootstrap");
      expect(fake.requests.filter((r) => r.method === "session.bootstrap")).toHaveLength(3);
    });
  }

  it("reads every attached view after a resume when one read fails, then reads again", async () => {
    await model.attach("s1");
    await model.attach("s2");
    revision = 9;
    let failures = 1;
    fake.on("session.view", (payload) => {
      const id = (payload as { session_id: string }).session_id;
      if (id === "s1" && failures-- > 0) return new FakeError("timeout", "the view timed out", 504);
      return view(id, revision);
    });
    fake.drop();
    await waitFor(() => model.view("s2")?.revision === 9, "the second view despite the first one's error");
    await waitFor(() => model.view("s1")?.revision === 9, "the first view on the next try");
    expect(model.isAttached("s1")).toBe(true);
  });

  it("reads again after a resume only the view that failed, not the list or the views it read", async () => {
    await model.attach("s1");
    await model.attach("s2");
    revision = 9;
    let failures = 1;
    const reads: string[] = [];
    fake.on("session.view", (payload) => {
      const id = (payload as { session_id: string }).session_id;
      reads.push(id);
      if (id === "s1" && failures-- > 0) return new FakeError("timeout", "the view timed out", 504);
      return view(id, revision);
    });
    const lists = (): number => fake.requests.filter((r) => r.method === "session.list").length;
    const listsBefore = lists();
    fake.drop();
    await waitFor(() => model.view("s1")?.revision === 9, "the first view on the next try");
    expect(reads).toEqual(["s1", "s2", "s1"]);
    expect(lists()).toBe(listsBefore + 1);
  });

  it("forgets an attached session that is gone after the gap", async () => {
    await model.attach("s2");
    sessions = [summary("s1", "one")];
    fake.drop();
    await waitFor(() => model.view("s2") === undefined && model.sessions().length === 1, "s2 forgotten");
    expect(model.isAttached("s2")).toBe(false);
  });
});

describe("reads that fail between resets", () => {
  it("reads a view again after a failed refresh, without another event", async () => {
    await model.attach("s1");
    let failures = 2;
    revision = 6;
    fake.on("session.view", (payload) => {
      viewReads += 1;
      const id = (payload as { session_id: string }).session_id;
      return failures-- > 0 ? new FakeError("timeout", "the view timed out", 504) : view(id, revision);
    });
    fake.latest().pushSessionEvent("s1", { type: "session_view_changed", payload: { revision: 6 } });
    await waitFor(() => model.view("s1")?.revision === 6, "the view after two failed reads");
    expect(viewReads).toBe(3);
  });

  it("reads the list again after a failed read, without another event", async () => {
    let failures = 2;
    let reads = 0;
    sessions = [summary("s2", "two"), summary("s1", "one")];
    fake.on("session.list", () => {
      reads += 1;
      return failures-- > 0 ? new FakeError("timeout", "the list timed out", 504) : { sessions };
    });
    fake.latest().push({ type: "session_moved", payload: { session_id: "s2" } });
    await waitFor(() => model.sessions().at(0)?.session_id === "s2", "the list after two failed reads");
    expect(reads).toBe(3);
  });

  it("stops reading a view again once the connection drops", async () => {
    await model.attach("s1");
    retryMs = 300;
    fake.on("session.view", (payload) => {
      const id = (payload as { session_id: string }).session_id;
      if (id !== "s1") return view(id, revision);
      viewReads += 1;
      if (viewReads === 1) return new FakeError("timeout", "the view timed out", 504);
      return view(id, revision);
    });
    fake.latest().pushSessionEvent("s1", { type: "session_view_changed", payload: { revision: 6 } });
    await waitFor(() => viewReads === 1, "the failed refresh");
    fake.drop();
    await waitFor(() => viewReads === 2, "the read after the reset");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(viewReads).toBe(2);
  });

  it("stops reading the list again once the connection drops", async () => {
    retryMs = 300;
    let reads = 0;
    fake.on("session.list", () => {
      reads += 1;
      return reads === 1 ? new FakeError("timeout", "the list timed out", 504) : { sessions };
    });
    fake.latest().push({ type: "session_moved", payload: { session_id: "s2" } });
    await waitFor(() => reads === 1, "the failed list read");
    fake.drop();
    await waitFor(() => reads === 2, "the read after the reset");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(reads).toBe(2);
  });
});
