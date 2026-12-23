import { KEY_PROTOCOL_PREFIX, VIEWER_CLOSE, VIEWER_PROTOCOL } from "@oriel/shared";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import { StreamsManager } from "../../domain/mirror/index.js";
import { RexClient } from "../../domain/rex/index.js";
import { listenOnHosts } from "../../listen.js";
import { OWNER_COOKIE, OWNER_KEY } from "../../testing/access.js";
import { noStatus, TEST_HOST, TEST_ORIGIN, TEST_PORT, TEST_SECRET, TEST_VERSION } from "../../testing/buildTestApp.js";
import { FakeError, FakeRex } from "../../testing/fake-rex.js";
import type { FakeStream } from "../../testing/fake-rex-data.js";
import { scriptFormat, type FormatHandle } from "../../testing/fake-rex-format.js";
import { testBinders } from "../../testing/listenTestApp.js";
import { rawRequest } from "../../testing/rawRequest.js";
import { openViewer, viewerPath, type TestViewer } from "../../testing/viewer-client.js";
import { waitFor } from "../../testing/waitFor.js";
import { rowsDrawnBy, snapshotOf, testGhostty } from "../../testing/ghostty.js";
import { kittyPicture } from "../../testing/kitty-picture.js";

const SESSION = "session:1";
const BLOCK = "block:1";
const PATH = viewerPath(SESSION, BLOCK);

let fake: FakeRex;
let block: FakeStream;
let app: FastifyInstance;
let port: number;
let appClosed: boolean;
let format: FormatHandle;

beforeEach(async () => {
  fake = new FakeRex();
  await fake.listen();
  fake.on("session.attach", () => ({}));
  format = scriptFormat(fake, { vt: "prompt\r\n", text: "prompt" }, 1000);
  for (const method of ["client.key", "block.event", "session.own_block", "com.superlogical.terminal.resize"]) {
    fake.on(method, () => ({}));
  }
  fake.on("com.superlogical.terminal.write", () => ({ bytes_written: 1 }));
  block = fake.data.stream(BLOCK);
  block.snapshot = snapshotOf("prompt\r\n");
  const rex = new RexClient({ socketPath: fake.socketPath, version: TEST_VERSION, backoff: () => 20 });
  rex.start();
  await waitFor(() => rex.getStatus().state === "ready", "ready");
  const streams = new StreamsManager({
    client: rex,
    ghostty: testGhostty(),
    sessions: { attach: (id) => rex.call("session.attach", { session_id: id }) as never },
    socketPath: fake.socketPath,
    backoff: () => 10,
    mirror: { quietMs: 40 },
  });
  app = await buildApp({
    config: { version: TEST_VERSION, publicPort: TEST_PORT },
    secret: TEST_SECRET,
    webDist: "/nonexistent-web-dist",
    rex,
    sessions: { sessions: () => [], attach: async () => ({}) as never },
    streams,
    status: noStatus(),
    viewerLimits: { perBlock: 2 },
  });
  appClosed = false;
  port = await listenOnHosts(app, ["127.0.0.1"], 0, testBinders(app));
});

afterEach(async () => {
  if (!appClosed) await app.close();
  await fake.stop();
});

const refusal = (path: string, request: Parameters<typeof openViewer>[2]) =>
  openViewer(port, path, request).then(
    (viewer) => {
      viewer.socket.terminate();
      return "opened";
    },
    (err: unknown) => (err instanceof Error ? err.message : String(err)),
  );

async function liveViewer(): Promise<TestViewer> {
  const viewer = await openViewer(port, PATH);
  await waitFor(() => viewer.messages.some((m) => m.type === "snapshot"), "a snapshot");
  return viewer;
}

describe("the viewer route's door", () => {
  it("refuses an upgrade without the cookie, without the key, from another Origin or without the protocol", async () => {
    const key = `${KEY_PROTOCOL_PREFIX}${OWNER_KEY}`;
    const good = { host: TEST_HOST, origin: TEST_ORIGIN, cookie: OWNER_COOKIE };
    expect(await refusal(PATH, { headers: { host: TEST_HOST, origin: TEST_ORIGIN } })).toBe("refused with 401");
    expect(await refusal(PATH, { protocols: [VIEWER_PROTOCOL], headers: good })).toBe("refused with 401");
    expect(await refusal(PATH, { headers: { ...good, origin: "http://evil.localhost:7690" } })).toBe(
      "refused with 403",
    );
    expect(await refusal(PATH, { protocols: [key], headers: good })).toBe("refused with 400");
    expect(await refusal(PATH, { headers: { ...good, host: "127.0.0.1:7690" } })).toBe("refused with 421");
  });

  it("refuses an id that is not one Rex could give", async () => {
    expect(await refusal(viewerPath("session/1", BLOCK), {})).toBe("refused with 400");
    expect(await refusal(viewerPath("a b", BLOCK), {})).toBe("refused with 400");
  });

  it("echoes only the viewer protocol, never the key", async () => {
    const viewer = await openViewer(port, PATH);
    expect(viewer.socket.protocol).toBe(VIEWER_PROTOCOL);
    viewer.socket.close();
  });

  it("answers a plain GET of the route with 404 once past the gate", async () => {
    const res = await rawRequest(port, `GET ${PATH} HTTP/1.1`, {
      host: TEST_HOST,
      cookie: OWNER_COOKIE,
      "x-oriel-key": OWNER_KEY,
      "sec-websocket-protocol": VIEWER_PROTOCOL,
    });
    expect(res.status).toBe(404);
  });
});

describe("viewing a block through Rex", () => {
  it("shows the screen, then the output, to two viewers, and forwards typing to Rex", async () => {
    const a = await liveViewer();
    const b = await liveViewer();
    expect(a.messages.find((m) => m.type === "snapshot")).toMatchObject({ cols: 80, rows: 24 });
    expect(JSON.stringify(a.messages)).toContain("prompt");
    expect(fake.data.ticketsIssued).toBe(1);
    block.send("hello\r\n");
    await waitFor(() => a.text().includes("hello") && b.text().includes("hello"), "output in both");
    a.send({ type: "input", data: "ls\r" });
    b.send({ type: "paste", text: "echo hi\n" });
    await waitFor(() => fake.requests.some((r) => r.method === "block.event"), "the paste");
    const write = fake.requests.find((r) => r.method === "com.superlogical.terminal.write");
    expect(write?.payload).toEqual({ session_id: SESSION, block_id: BLOCK, args: { data: "ls\r" } });
    a.socket.close();
    b.socket.close();
  });

  it("sends a picture on as the program sent it, and a second viewer gets the same rows", async () => {
    const a = await liveViewer();
    block.send(`IMG\r\n${kittyPicture()}AFTER\r\n`);
    await waitFor(() => a.text().includes("AFTER"), "the output after the picture");
    // Longer than the quiet moment after which a viewer that misses something gets a snapshot.
    await new Promise((resolve) => setTimeout(resolve, 500));
    const b = await liveViewer();
    const rows = (viewer: TestViewer): string[] => rowsDrawnBy(viewer.screen() ?? "", 80, 24);
    // The picture's 4 rows start under IMG, and the output goes on in the column after its 8.
    expect(rows(a)).toEqual(["prompt", "IMG", "", "", "", "        AFTER"]);
    expect(rows(b)).toEqual(rows(a));
    expect(a.messages.filter((m) => m.type === "snapshot")).toHaveLength(1);
    expect(a.text()).toContain(kittyPicture());
    expect(format.formatArgs.filter((args) => args["format"] === "vt")).toEqual([]);
    a.socket.close();
    b.socket.close();
  });

  it("closes viewers with 4000 when the block closes", async () => {
    const a = await liveViewer();
    block.closeWith(4000, "block closed");
    expect(await a.closed).toEqual({ code: VIEWER_CLOSE.blockClosed, reason: "block closed" });
  });

  it.each(["session.attach", "data.connect"])(
    "closes viewers, old and new, with 4000 when %s answers 404 after Rex forgot the page's block",
    async (method) => {
      const a = await liveViewer();
      fake.on(method, () => new FakeError("session_not_found", "no such session", 404));
      fake.forgetClients();
      fake.drop();
      const closed = { code: VIEWER_CLOSE.blockClosed, reason: "block closed" };
      expect(await a.closed).toEqual(closed);
      const b = await openViewer(port, PATH);
      expect(await b.closed).toEqual(closed);
    },
  );

  it("closes viewers with 4001, to try again, when Rex refuses the block with another status", async () => {
    const a = await liveViewer();
    fake.on("data.connect", () => new FakeError("internal", "no", 500));
    fake.forgetClients();
    fake.drop();
    expect((await a.closed).code).toBe(VIEWER_CLOSE.streamFailed);
  });

  it("closes a third viewer of a block with 4002", async () => {
    await liveViewer();
    await liveViewer();
    const third = await openViewer(port, PATH);
    expect((await third.closed).code).toBe(VIEWER_CLOSE.tooManyViewers);
  });

  it("closes viewers with 1001 when Oriel shuts down, without waiting for them", async () => {
    const a = await liveViewer();
    const started = performance.now();
    appClosed = true;
    await app.close();
    expect((await a.closed).code).toBe(VIEWER_CLOSE.shuttingDown);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
