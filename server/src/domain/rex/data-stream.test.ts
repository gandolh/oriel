import WebSocket from "ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeHandshakeReply, encodeHello, encodeResume } from "../../lib/handshake.js";
import type { ResizeMessage } from "../../lib/rex1.js";
import { FakeError, FakeRex } from "../../testing/fake-rex.js";
import { encodeRex1 } from "../../testing/rex-wire.js";
import type { FakeStream } from "../../testing/fake-rex-data.js";
import { escapedErrors } from "../../testing/escapedErrors.js";
import { recordingLogger } from "../../testing/recordingLogger.js";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient } from "./client.js";
import { DataStream, TERMINAL_DATA_PROTOCOL, type StreamStatus } from "./data-stream.js";
import { RexError } from "./errors.js";

const SESSION = "session:1";
const BLOCK = "block:1";

let fake: FakeRex;
let client: RexClient;
let stream: DataStream | null;
const logs: string[] = [];
let bytes: Buffer[];
let resizes: Array<{ message: ResizeMessage; first: boolean }>;
let snapshots: Array<Buffer | null>;
let startOvers: number;
let statuses: StreamStatus[];
let attached: number;

const logger = recordingLogger(logs);

beforeEach(() => {
  fake = new FakeRex();
  logs.length = 0;
  bytes = [];
  onBytes = null;
  resizes = [];
  snapshots = [];
  startOvers = 0;
  statuses = [];
  attached = 0;
  stream = null;
});

afterEach(async () => {
  stream?.release();
  client?.close();
  await fake.stop();
});

let onBytes: ((data: Buffer) => void) | null = null;

function makeStream(
  now?: () => number,
  freshLimit?: { count: number; windowMs: number },
  snapshotMaxBytes?: number,
): DataStream {
  stream = new DataStream({
    now,
    freshLimit,
    snapshotMaxBytes,
    client,
    socketPath: fake.socketPath,
    sessionId: SESSION,
    blockId: BLOCK,
    ensureAttached: async () => {
      attached += 1;
    },
    logger,
    backoff: () => 10,
    handlers: {
      onStartOver: () => {
        startOvers += 1;
      },
      onSnapshot: (message, snapshot) => {
        resizes.push({ message, first: true });
        snapshots.push(snapshot);
      },
      onResize: (message) => resizes.push({ message, first: false }),
      onTheme: () => undefined,
      onChildExited: () => undefined,
      onBytes: (data) => {
        bytes.push(data);
        onBytes?.(data);
      },
      onStatus: (status) => statuses.push(status),
    },
  });
  return stream;
}

async function open(now?: () => number): Promise<{ stream: DataStream; block: FakeStream }> {
  await fake.listen();
  client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0", logger, backoff: () => 20 });
  client.start();
  await waitFor(() => client.getStatus().state === "ready", "ready");
  const s = makeStream(now);
  const block = fake.data.stream(BLOCK);
  s.start();
  await waitFor(() => s.status().phase === "live" && resizes.length === 1, "the stream to be live");
  return { stream: s, block };
}

const text = (): string => Buffer.concat(bytes).toString("utf8");

describe("the stream's life", () => {
  it("ends the snapshot at the first resize and hands its bytes over whole, without parsing them", async () => {
    await fake.listen();
    fake.data.stream(BLOCK).snapshot = Buffer.from("\x00\x01 binary \x1b[31m not parsed ");
    fake.data.stream(BLOCK).theme = { foreground: "ffffff" };
    client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0", logger });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "ready");
    makeStream().start();
    await waitFor(() => resizes.length === 1, "the first resize");
    fake.data.stream(BLOCK).send("hello");
    await waitFor(() => text() === "hello", "program bytes");
    expect(resizes[0]).toMatchObject({ first: true, message: { cols: 80, rows: 24 } });
    expect(snapshots).toEqual([Buffer.from("\x00\x01 binary \x1b[31m not parsed ")]);
    expect(startOvers).toBe(1);
    fake.data.stream(BLOCK).sendResize(100, 30);
    await waitFor(() => resizes.length === 2, "the second resize");
    expect(resizes[1]).toMatchObject({ first: false, message: { cols: 100, rows: 30 } });
    expect(text()).toBe("hello");
  });

  it("hands over no snapshot when it is over the limit, and goes on with the stream", async () => {
    await fake.listen();
    fake.data.stream(BLOCK).snapshot = Buffer.alloc(100, 0x41);
    client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0", logger });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "ready");
    makeStream(undefined, undefined, 99).start();
    await waitFor(() => resizes.length === 1, "the first resize");
    fake.data.stream(BLOCK).send("after");
    await waitFor(() => text() === "after", "program bytes");
    expect(snapshots).toEqual([null]);
  });

  it("delivers nothing more of a chunk once a handler starts the stream over", async () => {
    const { stream: s, block } = await open();
    onBytes = (data) => {
      if (data.toString().startsWith("one")) s.start();
    };
    const theme = encodeRex1(block.nonce, { type: "theme", foreground: "ffffff" });
    block.send(Buffer.concat([Buffer.from("one"), theme, Buffer.from("two")]));
    await waitFor(() => fake.data.ticketsIssued === 2 && startOvers === 2, "a fresh stream");
    expect(text()).toBe("one");
  });

  it("asks for the session to be attached before it asks for a ticket", async () => {
    await open();
    expect(attached).toBe(1);
    expect(fake.data.ticketsIssued).toBe(1);
  });

  it("opens once the control connection is ready, with the stream started before it", async () => {
    await fake.reserve();
    client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0", logger, backoff: () => 20 });
    client.start();
    makeStream().start();
    expect(stream?.status().phase).toBe("connecting");
    await fake.listen();
    await waitFor(() => stream?.status().phase === "live", "live after Rex came up", 5000);
    expect(fake.data.ticketsIssued).toBe(1);
  });

  it("resumes a dropped connection with the exact raw count, which includes the snapshot and messages", async () => {
    const { stream: s, block } = await open();
    block.send("one\r\n");
    block.sendMessage({ type: "theme", foreground: "00ff00" });
    block.send("two\r\n");
    await waitFor(() => text() === "one\r\ntwo\r\n", "output");
    await waitFor(() => s.resumeOffset() === block.sent, "every byte received");
    const before = s.resumeOffset();
    expect(before).toBeGreaterThan(text().length);
    block.drop();
    block.send("three\r\n");
    await waitFor(() => text() === "one\r\ntwo\r\nthree\r\n", "output after the resume");
    expect(block.resumes).toEqual([BigInt(before)]);
    expect(fake.data.ticketsIssued).toBe(1);
    expect(startOvers).toBe(1);
    expect(s.resumeOffset()).toBe(block.sent);
  });

  it("judges the resume window on the monotonic clock, so a wall-clock jump past it still resumes", async () => {
    const { stream: s, block } = await open();
    block.send("one\r\n");
    await waitFor(() => s.resumeOffset() === block.sent, "every byte received");
    const wall = Date.now();
    let reads = 0;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => wall + (reads += 1) * 61_000);
    try {
      block.drop();
      await waitFor(() => block.resumes.length === 1 && block.connected, "a resume");
    } finally {
      clock.mockRestore();
    }
    expect(fake.data.ticketsIssued).toBe(1);
    expect(startOvers).toBe(1);
  });

  it("starts over when the resume window has passed", async () => {
    let elapsed = 0;
    const { block } = await open(() => (elapsed += 61_000));
    block.drop();
    await waitFor(() => startOvers === 2 && stream?.status().phase === "live", "a fresh stream");
    expect(block.resumes).toEqual([]);
    expect(fake.data.ticketsIssued).toBe(2);
  });

  it("resumes after close 1001 keepalive timeout", async () => {
    const { block } = await open();
    block.closeWith(1001, "keepalive timeout");
    await waitFor(() => block.resumes.length === 1 && block.connected, "a resume");
    expect(fake.data.ticketsIssued).toBe(1);
    expect(startOvers).toBe(1);
  });

  it("starts over with a new ticket after data provider canceled, without a resume", async () => {
    const { block } = await open();
    block.closeWith(1001, "data provider canceled");
    await waitFor(() => startOvers === 2 && stream?.status().phase === "live", "a fresh stream");
    expect(block.resumes).toEqual([]);
    expect(fake.data.ticketsIssued).toBe(2);
  });

  it("starts over with a new ticket and a new snapshot after 1013", async () => {
    const { block } = await open();
    block.closeWith(1013, "data reconnect required");
    await waitFor(() => startOvers === 2 && stream?.status().phase === "live", "a fresh stream");
    expect(fake.data.ticketsIssued).toBe(2);
    expect(resizes.map((r) => r.first)).toEqual([true, true]);
  });

  it("waits before a fourth start-over within the window, and logs the wait", async () => {
    await fake.listen();
    client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0", logger, backoff: () => 20 });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "ready");
    const s = makeStream(undefined, { count: 3, windowMs: 600 });
    const block = fake.data.stream(BLOCK);
    const started = performance.now();
    s.start();
    for (let n = 1; n <= 3; n += 1) {
      await waitFor(() => startOvers === n && s.status().phase === "live", `fresh stream ${n}`);
      block.closeWith(1013, "data reconnect required");
    }
    await waitFor(() => logs.some((line) => line.includes("started over 3 times")), "the wait to be logged");
    expect(fake.data.ticketsIssued).toBe(3);
    await waitFor(() => startOvers === 4 && s.status().phase === "live", "the fourth stream", 3000);
    expect(performance.now() - started).toBeGreaterThanOrEqual(550);
    expect(fake.data.ticketsIssued).toBe(4);
  });

  it("starts over after a refused RESUME", async () => {
    const { block } = await open();
    block.rejectNextResume = 0x03;
    block.drop();
    await waitFor(() => startOvers === 2 && stream?.status().phase === "live", "a fresh stream");
    expect(block.resumes).toHaveLength(1);
    expect(fake.data.ticketsIssued).toBe(2);
  });

  it("ends with an error, with no retry, when the fresh HELLO is refused too", async () => {
    const { block } = await open();
    block.rejectNextHello = 0x01;
    block.closeWith(1013, "data reconnect required");
    await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    expect(stream?.status().end?.kind).toBe("error");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fake.data.ticketsIssued).toBe(2);
    expect(block.hellos).toBe(2);
    expect(stream?.status().phase).toBe("ended");
  });

  it("ends for good on 4000 block closed", async () => {
    const { block } = await open();
    block.closeWith(4000, "block closed");
    await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    expect(stream?.status().end).toEqual({ kind: "block-closed", reason: "block closed" });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.data.ticketsIssued).toBe(1);
  });

  it("ends with an error on data provider failed and data provider unavailable", async () => {
    const { block } = await open();
    block.closeWith(1011, "data provider failed");
    await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    expect(stream?.status().end).toEqual({ kind: "error", reason: "data provider failed" });
  });

  for (const code of [1008, 1013]) {
    it(`ends with an error, with no retry, when a welcomed stream closes with ${code} data handshake rejected`, async () => {
      const { block } = await open();
      block.closeWith(code, "data handshake rejected");
      await waitFor(() => stream?.status().phase === "ended", "the stream to end");
      expect(stream?.status().end?.kind).toBe("error");
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(fake.data.ticketsIssued).toBe(1);
      expect(block.resumes).toEqual([]);
      expect(stream?.status().phase).toBe("ended");
    });
  }

  it("resumes when a fresh HELLO is refused with 0x02 and a token is held", async () => {
    const { block } = await open();
    await waitFor(() => stream?.resumeOffset() === block.sent, "every byte received");
    block.rejectNextHello = 0x02;
    block.closeWith(1013, "data reconnect required");
    await waitFor(() => block.resumes.length === 1 && stream?.status().phase === "live", "a resume after 0x02");
    expect(startOvers).toBe(1);
    expect(fake.data.ticketsIssued).toBe(2);
  });

  it("ends a stream when the server closes it with 1000, and closes with 1000 on release", async () => {
    const { stream: s, block } = await open();
    s.release();
    await waitFor(() => block.clientClosedWith === 1000, "the close");
    expect(s.status()).toEqual({ phase: "ended", end: { kind: "released", reason: "released" } });
  });

  it("starts over after a control reset that did not resume, once, when the cancel arrives too", async () => {
    const { block } = await open();
    fake.forgetClients();
    fake.drop();
    block.closeWith(1001, "data provider canceled");
    await waitFor(() => startOvers === 2 && stream?.status().phase === "live", "a fresh stream");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.data.ticketsIssued).toBe(2);
    expect(block.hellos).toBe(2);
  });

  it("does not start over after a control reset that resumed", async () => {
    await open();
    fake.drop();
    await waitFor(
      () => client.getStatus().state === "ready" && fake.connections.length === 1,
      "the control connection back",
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fake.data.ticketsIssued).toBe(1);
    expect(startOvers).toBe(1);
  });

  it("starts an errored stream again after a control reset", async () => {
    const { block } = await open();
    block.closeWith(1011, "data provider failed");
    await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    fake.drop();
    await waitFor(() => stream?.status().phase === "live" && startOvers === 2, "a fresh stream after the reset", 5000);
    expect(fake.data.ticketsIssued).toBe(2);
  });

  it("keeps tokens out of the logs", async () => {
    const { block } = await open();
    block.drop();
    await waitFor(() => block.resumes.length === 1, "a resume");
    for (const token of fake.tokens) expect(logs.join("\n")).not.toContain(token);
    expect(logs.join("\n")).not.toMatch(/[0-9a-f]{32}/);
  });
});

describe("the fake's own checks", () => {
  async function exchange(message: Buffer): Promise<{ socket: WebSocket; replies: Buffer[] }> {
    const socket = new WebSocket(`ws+unix://${fake.socketPath}:/api/data`, TERMINAL_DATA_PROTOCOL);
    const replies: Buffer[] = [];
    socket.on("message", (d) => replies.push(d as Buffer));
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    socket.send(message);
    await waitFor(() => replies.length > 0, "a handshake reply");
    return { socket, replies };
  }

  it("refuses a RESUME with a wrong count, a wrong token and an unknown ticket", async () => {
    await fake.listen();
    const block = fake.data.stream(BLOCK);
    const hello = await exchange(encodeHello(fake.data.issueTicket(BLOCK)) as Buffer);
    const welcome = decodeHandshakeReply(hello.replies[0] as Buffer);
    if (welcome.kind !== "welcome") throw new Error("no welcome");
    await waitFor(() => block.sent > 0 && hello.replies.length >= 3, "the snapshot");
    hello.socket.terminate();
    const sent = block.sent;
    const resume = async (token: Buffer, count: number): Promise<unknown> => {
      const { socket, replies } = await exchange(encodeResume(token, count));
      socket.terminate();
      return decodeHandshakeReply(replies[0] as Buffer);
    };
    expect(await resume(welcome.welcome.token, sent - 1)).toEqual({ kind: "reject", reason: 0x03 });
    expect(await resume(welcome.welcome.token, sent + 1)).toEqual({ kind: "reject", reason: 0x05 });
    expect(await resume(Buffer.alloc(16, 7), sent)).toEqual({ kind: "reject", reason: 0x01 });
    const unknown = await exchange(encodeHello("AAAAAAAAAAAAAAAAAAAAAA") as Buffer);
    expect(decodeHandshakeReply(unknown.replies[0] as Buffer)).toEqual({ kind: "reject", reason: 0x01 });
    unknown.socket.terminate();
    expect(await resume(welcome.welcome.token, sent)).toMatchObject({ kind: "welcome" });
  });
});

describe("errors at the boundaries", () => {
  async function ready(): Promise<void> {
    await fake.listen();
    client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0", logger, backoff: () => 20 });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "ready");
  }

  function streamWith(
    socketPath: string,
    failOn: StreamStatus["phase"] | null,
    ensureAttached: () => Promise<unknown> = async () => undefined,
  ): DataStream {
    stream = new DataStream({
      client,
      socketPath,
      sessionId: SESSION,
      blockId: BLOCK,
      ensureAttached,
      logger,
      backoff: () => 10,
      handlers: {
        onStartOver: () => undefined,
        onSnapshot: (message, snapshot) => {
          resizes.push({ message, first: true });
          snapshots.push(snapshot);
        },
        onResize: (message) => resizes.push({ message, first: false }),
        onTheme: () => undefined,
        onChildExited: () => undefined,
        onBytes: (data) => bytes.push(data),
        onStatus: (status) => {
          statuses.push(status);
          if (status.phase === failOn) throw new Error(`the status handler failed on ${status.phase}`);
        },
      },
    });
    return stream;
  }

  for (const phase of ["connecting", "live"] as const) {
    it(`logs a status handler that throws on ${phase} and goes on, with nothing escaping`, async () => {
      await ready();
      const block = fake.data.stream(BLOCK);
      const caught = await escapedErrors(async () => {
        streamWith(fake.socketPath, phase).start();
        await waitFor(() => resizes.length === 1, "the first resize");
        block.send("after\r\n");
        await waitFor(() => text() === "after\r\n", "program bytes");
      });
      expect(caught).toEqual([]);
      expect(stream?.status().phase).toBe("live");
      expect(logs.filter((line) => line.includes(`the status handler failed on ${phase}`))).toHaveLength(1);
    });
  }

  it("ends as a closed block when the session to attach is gone", async () => {
    await ready();
    streamWith(fake.socketPath, null, async () => {
      throw new RexError("session_not_found", "no such session", 404);
    }).start();
    await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    expect(stream?.status().end).toEqual({ kind: "block-closed", reason: "block closed" });
    expect(fake.data.ticketsIssued).toBe(0);
  });

  it("ends as a closed block when data.connect answers 404", async () => {
    await ready();
    fake.on("data.connect", () => new FakeError("block_not_found", "no such block", 404));
    streamWith(fake.socketPath, null).start();
    await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    expect(stream?.status().end).toEqual({ kind: "block-closed", reason: "block closed" });
  });

  it.each([
    ["session.attach", () => Promise.reject(new RexError("busy", "later", 503))],
    ["data.connect", undefined],
  ])("ends with an error naming %s when it is refused with another status", async (method, attach) => {
    await ready();
    fake.on("data.connect", () => new FakeError("busy", "later", 503));
    streamWith(fake.socketPath, null, attach).start();
    await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    expect(stream?.status().end).toEqual({ kind: "error", reason: `${method} failed (busy)` });
  });

  it("ends the stream with an error when its data socket cannot be opened, with nothing escaping", async () => {
    await ready();
    fake.data.stream(BLOCK);
    const caught = await escapedErrors(async () => {
      streamWith("not a socket path#", null).start();
      await waitFor(() => stream?.status().phase === "ended", "the stream to end");
    });
    expect(caught).toEqual([]);
    expect(stream?.status().end?.kind).toBe("error");
  });
});
