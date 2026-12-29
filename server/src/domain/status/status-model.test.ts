import type { SessionStatus } from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeRex } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient, SessionModel } from "../rex/index.js";
import { StatusModel } from "./status-model.js";

const TERMINAL = "com.superlogical.terminal";

let fake: FakeRex;
let client: RexClient;
let sessions: SessionModel;
let model: StatusModel;
let list: Array<{ session_id: string; label: string }>;
let blocks: Record<string, string[]>;
let changes: SessionStatus[];

const view = (id: string) => ({
  revision: 1,
  session_id: id,
  label: id,
  active_window_id: "w1",
  windows: [
    {
      window_id: "w1",
      focused_block_id: blocks[id]?.[0] ?? null,
      layers: [
        {
          layer_id: "l1",
          kind: "tiled",
          bounds: [0, 0, 1, 1],
          layout: null,
          blocks: (blocks[id] ?? []).map((b) => ({ block_id: b, creator_name: TERMINAL })),
        },
      ],
    },
  ],
});

async function start(): Promise<void> {
  await fake.listen();
  client = new RexClient({ socketPath: fake.socketPath, version: "0", backoff: () => 20 });
  sessions = new SessionModel(client, undefined, { backoff: () => 20 });
  model = new StatusModel(client, sessions, { backoff: () => 20, now: () => new Date("2026-12-18T12:00:00Z") });
  model.onSessionChanged((status) => changes.push(status));
  client.start();
  await waitFor(() => model.list().length === list.length, "every session");
  await waitFor(() => fake.status.reads.length === 2 * Object.values(blocks).flat().length, "every block read");
}

const status = (id: string): SessionStatus | undefined => model.get(id);
const state = (id: string) => {
  const s = status(id);
  return s ? { state: s.state, unseen: s.unseen } : undefined;
};

beforeEach(() => {
  fake = new FakeRex();
  changes = [];
  list = [
    { session_id: "s1", label: "work" },
    { session_id: "s2", label: "play" },
  ];
  blocks = { s1: ["b1", "b2"], s2: ["b3"] };
  fake.on("session.bootstrap", () => ({ client_id: "c", attach_all: { sessions: list }, attached_sessions: [] }));
  fake.on("session.list", () => ({ sessions: list }));
  fake.on("session.attach", (payload) => ({
    client_id: "c",
    view: view((payload as { session_id: string }).session_id),
  }));
  fake.on("session.view", (payload) => view((payload as { session_id: string }).session_id));
});

afterEach(async () => {
  client.close();
  await fake.stop();
});

describe("reading what Rex holds", () => {
  it("reads each terminal's records and title once when it first learns of it", async () => {
    fake.status.seed("b1", "", { state: "working", app: "claude-code", msg: "reading files", progress: 40 });
    await start();
    expect(status("s1")).toMatchObject({
      id: "s1",
      label: "work",
      state: "working",
      app: "claude-code",
      msg: "reading files",
      progress: 40,
      unseen: false,
    });
    expect(state("s2")).toEqual({ state: "idle", unseen: false });
    const reads = fake.status.reads.map((r) => `${r.method} ${r.blockId}`).sort();
    expect(reads).toEqual([
      "program_status b1",
      "program_status b2",
      "program_status b3",
      "title b1",
      "title b2",
      "title b3",
    ]);
  });

  it("starts a session already done as done, not unseen: it didn't finish while Oriel watched", async () => {
    fake.status.seed("b1", "", { state: "done" });
    await start();
    expect(state("s1")).toEqual({ state: "done", unseen: false });
  });

  it("reads every block again after a control reset, and notices a finish that happened meanwhile", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "working" });
    await waitFor(() => status("s1")?.state === "working", "working");
    const readsBefore = fake.status.reads.length;
    fake.status.seed("b1", "", { state: "done" });
    fake.forgetClients();
    fake.drop();
    await waitFor(() => fake.status.reads.length >= readsBefore + 6, "the reads after the reset");
    await waitFor(() => status("s1")?.state === "done", "done");
    expect(state("s1")).toEqual({ state: "done", unseen: true });
  });
});

describe("the most urgent state wins", () => {
  it("in a block, then in a session: blocked, error, working, done, idle", async () => {
    await start();
    const steps: Array<[string, string, string, string]> = [
      ["b1", "", "idle", "idle"],
      ["b2", "", "done", "done"],
      ["b1", "", "working", "working"],
      ["b2", "", "error", "error"],
      ["b1", "task", "blocked", "blocked"],
      ["b2", "", "idle", "blocked"],
    ];
    for (const [block, id, reported, shown] of steps) {
      fake.status.report("s1", block, id, { state: reported });
      await waitFor(() => status("s1")?.state === shown, `${shown} after ${block} reports ${reported}`);
    }
    expect(state("s2")).toEqual({ state: "idle", unseen: false });
  });

  it("takes an unknown state as idle, an unknown kind as none, and keeps progress to 0-100", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "pondering", kind: "permission" });
    await waitFor(() => changes.length > 0, "a change");
    expect(status("s1")).toMatchObject({ state: "idle", kind: null });
    fake.status.report("s1", "b1", "", { state: "blocked", kind: "telepathy", progress: 250 });
    await waitFor(() => status("s1")?.state === "blocked", "blocked");
    expect(status("s1")).toMatchObject({ kind: null, progress: 100 });
    fake.status.report("s1", "b1", "", { state: "blocked", kind: "permission", app: "claude-code" });
    await waitFor(() => status("s1")?.kind === "permission", "permission");
    expect(status("s1")).toMatchObject({ app: "claude-code", progress: null });
  });
});

describe("finished, not seen", () => {
  for (const [how, finish] of [
    ["done", () => fake.status.report("s1", "b1", "", { state: "done" })],
    ["idle", () => fake.status.report("s1", "b1", "", { state: "idle" })],
    ["no record at all", () => fake.status.remove("s1", "b1", [""], "clear")],
  ] as const) {
    it(`shows done and unseen when the session leaves working for ${how}`, async () => {
      await start();
      fake.status.report("s1", "b1", "", { state: "working", app: "claude-code" });
      await waitFor(() => status("s1")?.state === "working", "working");
      finish();
      await waitFor(() => status("s1")?.unseen === true, "unseen");
      expect(status("s1")).toMatchObject({ state: "done", unseen: true, app: "claude-code", kind: null });
    });
  }

  it("shows error and unseen when a blocked session ends in an error", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "blocked", kind: "question" });
    await waitFor(() => status("s1")?.state === "blocked", "blocked");
    fake.status.report("s1", "b1", "", { state: "error", msg: "exit status 1" });
    await waitFor(() => status("s1")?.unseen === true, "unseen");
    expect(status("s1")).toMatchObject({ state: "error", unseen: true, msg: "exit status 1" });
  });

  it("stays done and unseen after Rex removes the records, dated by the finishing report", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "working" });
    await waitFor(() => status("s1")?.state === "working", "working");
    fake.status.report("s1", "b1", "", { state: "done", updated_at: "2026-12-18T11:00:00Z" });
    await waitFor(() => status("s1")?.unseen === true, "unseen");
    fake.status.remove("s1", "b1", [""], "prompt");
    await waitFor(() => changes.at(-1)?.updatedAt === "2026-12-18T11:00:00Z" && status("s1")?.state === "done", "kept");
    expect(status("s1")).toMatchObject({ state: "done", unseen: true });
  });

  it("dates a finish with no record left by Oriel's clock", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "working" });
    await waitFor(() => status("s1")?.state === "working", "working");
    fake.status.remove("s1", "b1", [""], "foreground");
    await waitFor(() => status("s1")?.unseen === true, "unseen");
    expect(status("s1")?.updatedAt).toBe("2026-12-18T12:00:00.000Z");
  });

  it("is cleared by seen, which then shows what Rex holds", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "working" });
    await waitFor(() => status("s1")?.state === "working", "working");
    fake.status.remove("s1", "b1", [""], "child_exited");
    await waitFor(() => status("s1")?.unseen === true, "unseen");
    expect(model.seen("s1")).toMatchObject({ state: "idle", unseen: false });
    expect(changes.at(-1)).toMatchObject({ id: "s1", state: "idle", unseen: false });
    expect(model.seen("nope")).toBeUndefined();
  });

  it("is replaced when a program in the session works again", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "working" });
    await waitFor(() => status("s1")?.state === "working", "working");
    fake.status.report("s1", "b1", "", { state: "done" });
    await waitFor(() => status("s1")?.unseen === true, "unseen");
    fake.status.report("s1", "b2", "", { state: "blocked", kind: "permission" });
    await waitFor(() => status("s1")?.state === "blocked", "blocked");
    expect(status("s1")).toMatchObject({ unseen: false, kind: "permission" });
  });

  it("isn't marked by a session that only ever reported done", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "done" });
    await waitFor(() => status("s1")?.state === "done", "done");
    expect(status("s1")?.unseen).toBe(false);
  });
});

describe("which terminals report a status", () => {
  const listed = () => changes.filter((c) => c.id === "s1").map((c) => c.reporting);

  it("lists a block from its first record until its last is removed, though the state stays", async () => {
    await start();
    expect(status("s1")?.reporting).toEqual([]);
    fake.status.report("s1", "b2", "", { state: "idle" });
    await waitFor(() => listed().length === 1, "the first record");
    expect(listed()).toEqual([["b2"]]);
    fake.status.report("s1", "b2", "task", { state: "idle" });
    fake.status.remove("s1", "b2", [""], "clear");
    fake.status.report("s1", "b1", "", { state: "idle" });
    await waitFor(() => status("s1")?.reporting.length === 2, "both blocks");
    fake.status.remove("s1", "b2", ["task"], "clear");
    await waitFor(() => status("s1")?.reporting.length === 1, "one block");
    expect(status("s1")).toMatchObject({ state: "idle", reporting: ["b1"] });
    expect(listed().at(-1)).toEqual(["b1"]);
    expect(status("s2")?.reporting).toEqual([]);
  });
});

describe("removals", () => {
  for (const reason of [
    "clear",
    "child_exited",
    "reset",
    "prompt",
    "foreground",
    "evicted",
    "a reason Rex adds later",
  ]) {
    it(`removes the records Rex names for the reason ${reason}`, async () => {
      await start();
      fake.status.report("s1", "b1", "", { state: "done" });
      fake.status.report("s1", "b1", "task", { state: "error" });
      fake.status.report("s1", "b1", "other", { state: "done" });
      await waitFor(() => status("s1")?.state === "error", "error");
      fake.status.remove("s1", "b1", ["", "task"], reason);
      await waitFor(() => status("s1")?.state === "done", "only the other record");
      fake.status.remove("s1", "b1", ["other"], reason);
      await waitFor(() => status("s1")?.state === "idle", "no record");
      expect(status("s1")).toMatchObject({ state: "idle", unseen: false });
    });
  }

  it("drops a block's records when it closes", async () => {
    await start();
    fake.status.report("s1", "b2", "", { state: "error" });
    await waitFor(() => status("s1")?.state === "error", "error");
    fake.latest().pushSessionEvent("s1", { type: "block_closed", payload: { block_id: "b2" } });
    await waitFor(() => status("s1")?.state === "idle", "idle");
    expect(status("s1")?.unseen).toBe(false);
  });
});

describe("titles, labels and the list", () => {
  it("carries the focused block's title, as plain text cut to 120 characters", async () => {
    fake.status.seed("b1", "", { state: "idle" });
    await start();
    fake.status.setTitle("s1", "b2", "not focused");
    fake.status.setTitle("s1", "b1", `vim\u001b[31m ${"é".repeat(200)}`);
    await waitFor(() => (status("s1")?.focusedTitle.length ?? 0) > 0, "a title");
    const title = status("s1")?.focusedTitle ?? "";
    expect(Array.from(title)).toHaveLength(120);
    expect(title.startsWith("vim [31m éé")).toBe(true);
  });

  it("carries a window's title as plain text cut to 200 characters, and tells whose windows it changed", async () => {
    await start();
    const told: string[] = [];
    model.onWindowsChanged((sessionId) => told.push(sessionId));
    const long = `vim\u001b\u0007[31m\u009b ${"😀".repeat(300)}`;
    fake.status.setTitle("s2", "b3", long);
    // The same title again is no change, as the answer to a block's first title read can be.
    fake.status.setTitle("s2", "b3", long);
    fake.status.setTitle("s1", "b1", "top");
    await waitFor(() => model.windows("s1")[0]?.title === "top", "the last title");
    expect(Array.from(model.windows("s2")[0]?.title ?? "")).toEqual([..."vim [31m  ", ...Array(190).fill("😀")]);
    expect(told).toEqual(["s2", "s1"]);
    expect(model.windows("s1")).toMatchObject([{ id: "w1", active: true, focusedBlockId: "b1", title: "top" }]);
  });

  it("cuts a message to 200 characters without splitting a character", async () => {
    await start();
    fake.status.report("s1", "b1", "", { state: "working", msg: "😀".repeat(300) });
    await waitFor(() => status("s1")?.state === "working", "working");
    expect(Array.from(status("s1")?.msg ?? "")).toEqual(Array(200).fill("😀"));
  });

  it("follows labels as one session's change, and new or removed sessions as a new list", async () => {
    await start();
    const lists: string[][] = [];
    model.onListChanged((all) => lists.push(all.map((s) => s.label)));
    fake.latest().pushSessionEvent("s1", { type: "session_label_changed", payload: { label: "labour" } });
    await waitFor(() => changes.at(-1)?.label === "labour", "the label");
    expect(lists).toEqual([]);
    blocks["s3"] = ["b4"];
    list.push({ session_id: "s3", label: "new" });
    fake.latest().push({ type: "session_created", payload: { session: { session_id: "s3", label: "new" } } });
    await waitFor(() => lists.length === 1, "a list with s3");
    fake.latest().push({ type: "session_destroyed", payload: { session_id: "s1" } });
    await waitFor(() => lists.length === 2, "a list without s1");
    expect(lists).toEqual([
      ["labour", "play", "new"],
      ["play", "new"],
    ]);
    expect(model.get("s1")).toBeUndefined();
  });
});
