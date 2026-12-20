import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeRex } from "../../testing/fake-rex.js";
import type { FakeStream } from "../../testing/fake-rex-data.js";
import { scriptFormat, type FormatHandle } from "../../testing/fake-rex-format.js";
import { rowsDrawnBy, snapshotOf, testGhostty } from "../../testing/ghostty.js";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient } from "../rex/index.js";
import { StreamsManager, type BlockHandle } from "./streams.js";

const SESSION = "session:1";
const BLOCK = "block:1";

let fake: FakeRex;
let client: RexClient;
let manager: StreamsManager;
let block: FakeStream;
let format: FormatHandle;
let attachCalls: string[];

beforeEach(async () => {
  fake = new FakeRex();
  await fake.listen();
  attachCalls = [];
  format = scriptFormat(fake, { vt: "prompt\r\n", text: "prompt" }, 1000);
  block = fake.data.stream(BLOCK);
  block.snapshot = snapshotOf("prompt\r\n");
  client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0", backoff: () => 20 });
  client.start();
  await waitFor(() => client.getStatus().state === "ready", "ready");
  manager = new StreamsManager({
    client,
    ghostty: testGhostty(),
    sessions: {
      attach: async (id) => {
        attachCalls.push(id);
        return {} as never;
      },
    },
    socketPath: fake.socketPath,
    backoff: () => 10,
    mirror: { quietMs: 60_000 },
  });
});

afterEach(async () => {
  manager.close();
  client.close();
  await fake.stop();
});

async function liveHandle(): Promise<BlockHandle> {
  const handle = manager.acquire(SESSION, BLOCK);
  await waitFor(() => handle.state().state === "live", "a live block");
  return handle;
}

describe("the streams manager", () => {
  it("attaches the session, opens the stream, decodes its snapshot and feeds the mirror live bytes", async () => {
    const handle = await liveHandle();
    expect(attachCalls).toEqual([SESSION]);
    block.send("hello\r\n");
    await waitFor(() => handle.mirror.since(handle.mirror.currentEpoch(), 0)?.length === 7, "output");
    const snap = handle.mirror.snapshot();
    if (!snap) throw new Error("no snapshot");
    expect(rowsDrawnBy(snap.data, snap.cols, snap.rows)).toEqual(["prompt", "hello"]);
    expect(snap.position).toBe(7);
    expect(format.formatArgs).toEqual([]);
  });

  it("keeps one stream for two holders and closes it with 1000 after the last release", async () => {
    const first = await liveHandle();
    const second = manager.acquire(SESSION, BLOCK);
    expect(second.mirror).toBe(first.mirror);
    expect(fake.data.ticketsIssued).toBe(1);
    first.release();
    first.release();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(block.connected).toBe(true);
    expect(block.clientClosedWith).toBeNull();
    second.release();
    await waitFor(() => block.clientClosedWith === 1000, "close 1000");
  });

  it("reports the stream's end as closed with its reason", async () => {
    const handle = await liveHandle();
    const states: string[] = [];
    handle.onState((s) => states.push(s.state));
    block.closeWith(4000, "block closed");
    await waitFor(() => handle.state().state === "closed", "closed");
    expect(handle.state()).toEqual({ state: "closed", reason: "block closed" });
    expect(states).toEqual(["closed"]);
  });

  it("starts every stream over after a control reset that did not resume, and decodes again", async () => {
    const handle = await liveHandle();
    const epoch = handle.mirror.currentEpoch();
    fake.forgetClients();
    fake.drop();
    await waitFor(
      () => fake.data.ticketsIssued === 2 && handle.state().state === "live" && handle.mirror.currentEpoch() > epoch,
      "a restarted stream",
    );
    expect(format.formatArgs).toEqual([]);
    expect(attachCalls).toHaveLength(2);
  });

  it("seeds from Rex's redraw when the snapshot doesn't decode", async () => {
    block.snapshot = Buffer.from("GHOSTSNP\x01 not a snapshot");
    const handle = await liveHandle();
    expect(format.formatArgs.filter((a) => a["format"] === "vt")).toHaveLength(1);
    const snap = handle.mirror.snapshot();
    expect(snap && rowsDrawnBy(snap.data, snap.cols, snap.rows)).toEqual(["prompt"]);
  });

  it("keeps the block opening when the fallback read fails, and seeds on the next reset", async () => {
    block.snapshot = Buffer.from("GHOSTSNP\x01 not a snapshot");
    format.failNext = "internal";
    const handle = manager.acquire(SESSION, BLOCK);
    await waitFor(() => format.formatArgs.length === 1, "the failed read");
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(handle.state()).toEqual({ state: "opening" });
    fake.drop();
    await waitFor(() => handle.state().state === "live", "live after the reset", 5000);
    expect(fake.data.ticketsIssued).toBe(1);
  });

  it("reports a block too large to keep with its size, and starts its stream over once it shrinks", async () => {
    const handle = await liveHandle();
    const states: unknown[] = [];
    handle.onState((state) => states.push(state));
    block.sendResize(2500, 1000);
    await waitFor(() => handle.state().state === "opening", "too large");
    expect(handle.state()).toEqual({ state: "opening", tooLarge: { cols: 2500, rows: 1000 } });
    block.sendResize(5000, 5000);
    await waitFor(() => states.length === 2, "the new size");
    block.snapshot = null;
    block.sendResize(100, 30);
    await waitFor(() => handle.state().state === "live" && fake.data.ticketsIssued === 2, "a fresh stream");
    expect(states).toEqual([
      { state: "opening", tooLarge: { cols: 2500, rows: 1000 } },
      { state: "opening", tooLarge: { cols: 5000, rows: 5000 } },
      { state: "opening" },
      { state: "live" },
    ]);
    expect(handle.mirror.snapshot()).toMatchObject({ cols: 100, rows: 30 });
  });

  it("starts a stream that ended with an error again when it is acquired again", async () => {
    const handle = await liveHandle();
    block.closeWith(1011, "data provider failed");
    await waitFor(() => handle.state().state === "closed", "closed");
    const again = manager.acquire(SESSION, BLOCK);
    await waitFor(() => again.state().state === "live", "live again");
    expect(fake.data.ticketsIssued).toBe(2);
  });

  it("keeps two blocks apart when their ids hold a slash", async () => {
    const one = manager.acquire("a/b", "c");
    const two = manager.acquire("a", "b/c");
    expect(two.mirror).not.toBe(one.mirror);
    await waitFor(() => fake.data.ticketsIssued === 2, "a ticket for each block");
    await waitFor(() => one.state().state === "live" && two.state().state === "live", "both blocks live");
    two.release();
    await waitFor(() => fake.data.stream("b/c").clientClosedWith === 1000, "the second block closed");
    expect(fake.data.stream("c").clientClosedWith).toBeNull();
    expect(one.state()).toEqual({ state: "live" });
  });

  it("releases every stream when it is closed", async () => {
    await liveHandle();
    manager.close();
    await waitFor(() => block.clientClosedWith === 1000, "close 1000");
    expect(() => manager.acquire(SESSION, BLOCK)).toThrow();
  });
});
