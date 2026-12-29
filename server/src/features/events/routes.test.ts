import { EVENTS_CLOSE, EVENTS_PATH, EVENTS_PROTOCOL, KEY_PROTOCOL_PREFIX } from "@oriel/shared";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RexClient, SessionModel } from "../../domain/rex/index.js";
import { StatusModel } from "../../domain/status/index.js";
import { listenOnHosts } from "../../listen.js";
import { OWNER_COOKIE, OWNER_KEY, ownerHeaders } from "../../testing/access.js";
import { buildTestApp, TEST_HOST, TEST_ORIGIN, TEST_VERSION } from "../../testing/buildTestApp.js";
import { openEvents, type EventsRequest } from "../../testing/events-client.js";
import { FakeRex } from "../../testing/fake-rex.js";
import { testBinders } from "../../testing/listenTestApp.js";
import { rawRequest } from "../../testing/rawRequest.js";
import { waitFor } from "../../testing/waitFor.js";

const TERMINAL = "com.superlogical.terminal";

let fake: FakeRex;
let rex: RexClient;
let app: FastifyInstance;
let appClosed: boolean;
let port: number;
let list: Array<{ session_id: string; label: string }>;

const single = (blockId: string) => ({ rect: [0, 0, 1, 1], block_id: blockId });
const split = (direction: string, ratio: number, before: unknown, after: unknown) => ({
  rect: [0, 0, 1, 1],
  split: { split_id: `split-${direction}`, direction, ratio, before, after },
});
const rexWindow = (id: string, label: string, focused: string, layout: unknown, blockIds: string[]) => ({
  window_id: id,
  label,
  focused_block_id: focused,
  layers: [
    {
      layer_id: `l-${id}`,
      kind: "tiled",
      bounds: [0, 0, 1, 1],
      layout,
      blocks: blockIds.map((b) => ({ block_id: b, creator_name: TERMINAL })),
    },
  ],
});

/** What the fake Rex holds for s1 once a test changes it; s2 keeps its one window. */
let changed: { revision: number; active: string; windows: Array<ReturnType<typeof rexWindow>> } | null;

/** Makes a change in the fake Rex as Rex makes one: a new view, and an event with its revision. */
function change(active: string, windows: Array<ReturnType<typeof rexWindow>>): void {
  changed = { revision: (changed?.revision ?? 1) + 1, active, windows };
  fake.latest().pushSessionEvent("s1", { type: "session_view_changed", payload: { revision: changed.revision } });
}

const view = (id: string) =>
  id === "s1" && changed
    ? {
        revision: changed.revision,
        session_id: id,
        label: id,
        active_window_id: changed.active,
        windows: changed.windows,
      }
    : firstView(id);

const firstView = (id: string) => ({
  revision: 1,
  session_id: id,
  label: id,
  active_window_id: "w1",
  windows: [
    {
      window_id: "w1",
      focused_block_id: `b-${id}`,
      layers: [
        {
          layer_id: "l1",
          kind: "tiled",
          bounds: [0, 0, 1, 1],
          layout: null,
          blocks: [{ block_id: `b-${id}`, creator_name: TERMINAL }],
        },
      ],
    },
  ],
});

beforeEach(async () => {
  fake = new FakeRex();
  changed = null;
  list = [
    { session_id: "s1", label: "work" },
    { session_id: "s2", label: "play" },
  ];
  fake.on("session.bootstrap", () => ({ client_id: "c", attach_all: { sessions: list }, attached_sessions: [] }));
  fake.on("session.list", () => ({ sessions: list }));
  fake.on("session.attach", (payload) => ({
    client_id: "c",
    view: view((payload as { session_id: string }).session_id),
  }));
  fake.on("session.view", (payload) => view((payload as { session_id: string }).session_id));
  fake.status.seed("b-s1", "", { state: "working", app: "codex" });
  await fake.listen();
  rex = new RexClient({ socketPath: fake.socketPath, version: TEST_VERSION, backoff: () => 20 });
  const sessions = new SessionModel(rex, undefined, { backoff: () => 20 });
  const status = new StatusModel(rex, sessions, { backoff: () => 20 });
  rex.start();
  await waitFor(() => fake.status.reads.length === 4, "both terminals read");
  app = await buildTestApp({ rex, sessions, status });
  appClosed = false;
  port = await listenOnHosts(app, ["127.0.0.1"], 0, testBinders(app));
});

afterEach(async () => {
  if (!appClosed) await app.close();
  await fake.stop();
});

const refusal = (request: EventsRequest) =>
  openEvents(port, request).then(
    (events) => {
      events.socket.terminate();
      return "opened";
    },
    (err: unknown) => (err instanceof Error ? err.message : String(err)),
  );

describe("the events route's door", () => {
  it("refuses an upgrade without the cookie, without the key, from another Origin or without the protocol", async () => {
    const key = `${KEY_PROTOCOL_PREFIX}${OWNER_KEY}`;
    const good = { host: TEST_HOST, origin: TEST_ORIGIN, cookie: OWNER_COOKIE };
    expect(await refusal({ headers: { host: TEST_HOST, origin: TEST_ORIGIN } })).toBe("refused with 401");
    expect(await refusal({ protocols: [EVENTS_PROTOCOL], headers: good })).toBe("refused with 401");
    expect(await refusal({ headers: { ...good, origin: "http://evil.localhost:7690" } })).toBe("refused with 403");
    expect(await refusal({ protocols: [key], headers: good })).toBe("refused with 400");
  });

  it("echoes only the events protocol, never the key", async () => {
    const events = await openEvents(port);
    expect(events.socket.protocol).toBe(EVENTS_PROTOCOL);
    events.socket.close();
  });

  it("answers a plain GET with 404 once past the gate", async () => {
    const res = await rawRequest(port, `GET ${EVENTS_PATH} HTTP/1.1`, {
      host: TEST_HOST,
      cookie: OWNER_COOKIE,
      "x-oriel-key": OWNER_KEY,
      "sec-websocket-protocol": EVENTS_PROTOCOL,
    });
    expect(res.status).toBe(404);
  });
});

describe("following the sessions", () => {
  it("sends Rex's state and every session, then each change as it happens", async () => {
    const events = await openEvents(port);
    await waitFor(() => events.messages.length >= 2, "the first two messages");
    expect(events.messages[0]).toEqual({ type: "rex", state: "ready" });
    expect(events.sessions().map((s) => [s.id, s.label, s.state, s.app])).toEqual([
      ["s1", "work", "working", "codex"],
      ["s2", "play", "idle", null],
    ]);
    fake.status.report("s2", "b-s2", "", { state: "blocked", kind: "permission", msg: "May I run rm?" });
    await waitFor(() => events.sessions()[1]?.state === "blocked", "s2 blocked");
    expect(events.sessions()[1]).toMatchObject({ kind: "permission", msg: "May I run rm?", unseen: false });
    fake.status.report("s1", "b-s1", "", { state: "done", app: "codex" });
    await waitFor(() => events.sessions()[0]?.state === "done", "s1 done");
    expect(events.sessions()[0]?.unseen).toBe(true);
    events.socket.close();
  });

  it("sends the whole list again when a session comes", async () => {
    const events = await openEvents(port);
    await waitFor(() => events.messages.length >= 2, "the first two messages");
    list.push({ session_id: "s3", label: "new" });
    fake.latest().push({ type: "session_created", payload: { session: { session_id: "s3", label: "new" } } });
    await waitFor(() => events.sessions().length === 3, "the new list");
    expect(events.messages.at(-1)?.type).toBe("sessions");
    events.socket.close();
  });

  it("sends each change of a session's windows, and all of them with a new socket's first list", async () => {
    fake.status.setTitle("s1", "b-s1", "vim");
    const events = await openEvents(port);
    await waitFor(() => events.sessions()[0]?.windows[0]?.title === "vim", "the first title");
    const mine = () => events.sessions()[0]?.windows ?? [];
    const tabs = () => mine().map((w) => [w.label, w.title, w.active]);
    const main = rexWindow("w1", "main", "b-s1", single("b-s1"), ["b-s1"]);
    const logs = rexWindow("w2", "logs", "b2", single("b2"), ["b2"]);

    change("w2", [main, logs]);
    await waitFor(() => mine().length === 2, "a window made");
    expect(tabs()).toEqual([
      ["main", "vim", false],
      ["logs", "", true],
    ]);
    change("w1", [main, logs]);
    await waitFor(() => mine()[0]?.active === true, "a window chosen");
    fake.status.setTitle("s1", "b2", "tail");
    await waitFor(() => mine()[1]?.title === "tail", "a title in the window behind");
    expect(tabs()).toEqual([
      ["main", "vim", true],
      ["logs", "tail", false],
    ]);

    change("w1", [main, { ...logs, label: "errors" }]);
    await waitFor(() => mine()[1]?.label === "errors", "a window renamed");

    change("w1", [rexWindow("w1", "main", "b3", split("vertical", 0.5, single("b-s1"), single("b3")), ["b-s1", "b3"])]);
    await waitFor(() => mine().length === 1, "a window closed and another split");
    expect(mine()).toEqual([
      {
        id: "w1",
        label: "main",
        title: "",
        active: true,
        focusedBlockId: "b3",
        layout: {
          type: "split",
          direction: "vertical",
          ratio: 0.5,
          before: { type: "block", blockId: "b-s1" },
          after: { type: "block", blockId: "b3" },
        },
      },
    ]);

    change("w1", [rexWindow("w1", "main", "b3", split("vertical", 0.7, single("b-s1"), single("b3")), ["b-s1", "b3"])]);
    const ratio = () => mine().map(({ layout }) => (layout?.type === "split" ? layout.ratio : null));
    await waitFor(() => ratio()[0] === 0.7, "a pane resized");

    change("w1", [main]);
    await waitFor(() => mine()[0]?.layout?.type === "block", "a pane closed");
    expect(tabs()).toEqual([["main", "vim", true]]);

    const second = await openEvents(port);
    await waitFor(() => second.messages.length >= 2, "the second socket's first list");
    expect(second.messages[1]).toMatchObject({ type: "sessions", sessions: [{ windows: mine() }, { id: "s2" }] });
    second.socket.close();
    events.socket.close();
  });

  it("marks a finish as seen, and says so to every socket", async () => {
    const events = await openEvents(port);
    fake.status.report("s1", "b-s1", "", { state: "done" });
    await waitFor(() => events.sessions()[0]?.unseen === true, "s1 unseen");
    const res = await app.inject({ method: "POST", url: "/api/sessions/s1/seen", headers: ownerHeaders() });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: "s1", state: "done", unseen: false });
    await waitFor(() => events.sessions()[0]?.unseen === false, "s1 seen");
    events.socket.close();
  });

  it("answers seen for an unknown session with 404, and a bad id with 400", async () => {
    const unknown = await app.inject({ method: "POST", url: "/api/sessions/s9/seen", headers: ownerHeaders() });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: "not_found" });
    const bad = await app.inject({ method: "POST", url: "/api/sessions/a%20b/seen", headers: ownerHeaders() });
    expect(bad.statusCode).toBe(400);
  });

  it("closes with 1008 when the page sends a message", async () => {
    const events = await openEvents(port);
    events.socket.send("hello");
    expect((await events.closed).code).toBe(EVENTS_CLOSE.unreadable);
  });

  it("closes every socket with 1001 when Oriel shuts down", async () => {
    const events = await openEvents(port);
    await app.close();
    appClosed = true;
    expect((await events.closed).code).toBe(EVENTS_CLOSE.shuttingDown);
  });
});
