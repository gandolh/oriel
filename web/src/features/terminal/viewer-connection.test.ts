import { VIEWER_CLOSE } from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewerConnection, type ConnectionStatus, type SocketLike, type ViewerEvents } from "./viewer-connection";

class FakeSocket implements SocketLike {
  binaryType: BinaryType = "blob";
  readyState = 0;
  sent: string[] = [];
  closedWith: number | null = null;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  readonly url: string;
  readonly protocols: string[];

  constructor(url: string, protocols: string[]) {
    this.url = url;
    this.protocols = protocols;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number): void {
    this.closedWith = code ?? null;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }

  message(data: unknown): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  drop(code: number): void {
    this.readyState = 3;
    this.onclose?.(new CloseEvent("close", { code }));
  }
}

const snapshot = JSON.stringify({
  type: "snapshot",
  cols: 80,
  rows: 24,
  epoch: 1,
  data: "hello",
  theme: null,
  exitCode: null,
});

let sockets: FakeSocket[];
let statuses: ConnectionStatus[];
let events: ViewerEvents & { calls: unknown[][] };
let protocolCalls: number;

function connect(): ViewerConnection {
  const connection = new ViewerConnection({
    url: "ws://oriel.localhost/api/view/s/b",
    protocols: () => {
      protocolCalls += 1;
      return ["oriel.view.v1", `oriel.key.k${protocolCalls}`];
    },
    events,
    createSocket: (url, protocols) => {
      const socket = new FakeSocket(url, protocols);
      sockets.push(socket);
      return socket;
    },
  });
  connection.start();
  return connection;
}

function latest(): FakeSocket {
  const socket = sockets.at(-1);
  if (!socket) throw new Error("no socket was opened");
  return socket;
}

describe("ViewerConnection", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    statuses = [];
    protocolCalls = 0;
    const calls: unknown[][] = [];
    events = {
      calls,
      status: (status) => statuses.push(status),
      snapshot: (message) => calls.push(["snapshot", message.data]),
      bytes: (data) => calls.push(["bytes", [...data]]),
      resize: (cols, rows) => calls.push(["resize", cols, rows]),
      theme: (theme) => calls.push(["theme", theme.foreground]),
      exited: (code) => calls.push(["exited", code]),
      error: (code, message) => calls.push(["error", code, message]),
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens a socket with the viewer protocol and reads bytes as an ArrayBuffer", () => {
    connect();
    const socket = latest();
    expect(socket.protocols).toEqual(["oriel.view.v1", "oriel.key.k1"]);
    expect(socket.binaryType).toBe("arraybuffer");
    expect(statuses).toEqual([{ kind: "connecting" }]);
  });

  it("says a block is too large to show, with its size, and opening again once it isn't", () => {
    connect();
    const socket = latest();
    socket.open();
    socket.message(JSON.stringify({ type: "state", state: "opening", reason: "too_large", cols: 5000, rows: 5000 }));
    socket.message(JSON.stringify({ type: "state", state: "opening" }));
    expect(statuses).toEqual([
      { kind: "connecting" },
      { kind: "opening", tooLarge: { cols: 5000, rows: 5000 } },
      { kind: "opening" },
    ]);
  });

  it("hands each message to its event and goes live with the snapshot", () => {
    connect();
    const socket = latest();
    socket.open();
    socket.message(JSON.stringify({ type: "state", state: "opening" }));
    socket.message(snapshot);
    socket.message(new Uint8Array([104, 105]).buffer);
    socket.message(JSON.stringify({ type: "resize", cols: 100, rows: 30 }));
    socket.message(
      JSON.stringify({
        type: "theme",
        theme: { foreground: "#ffffff", background: null, cursor: null, palette: null, scheme: null },
      }),
    );
    socket.message(JSON.stringify({ type: "exited", code: 0 }));
    socket.message(JSON.stringify({ type: "error", code: "rex_refused", message: "no" }));
    expect(statuses).toEqual([{ kind: "connecting" }, { kind: "opening" }, { kind: "live" }]);
    expect(events.calls).toEqual([
      ["snapshot", "hello"],
      ["bytes", [104, 105]],
      ["resize", 100, 30],
      ["theme", "#ffffff"],
      ["exited", 0],
      ["error", "rex_refused", "no"],
    ]);
  });

  it("ignores a message it can't read", () => {
    connect();
    latest().message("{not json");
    latest().message(JSON.stringify({ type: "mystery" }));
    expect(events.calls).toEqual([]);
  });

  it("sends only while the socket is open", () => {
    const connection = connect();
    expect(connection.send({ type: "input", data: "x" })).toBe(false);
    latest().open();
    expect(connection.send({ type: "input", data: "x" })).toBe(true);
    expect(latest().sent).toEqual([JSON.stringify({ type: "input", data: "x" })]);
  });

  it("opens again after a drop, with a fresh key, and backs off until a snapshot arrives", async () => {
    connect();
    latest().drop(1006);
    expect(statuses.at(-1)).toEqual({ kind: "retrying", delayMs: 1000 });
    await vi.advanceTimersByTimeAsync(999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sockets).toHaveLength(2);
    expect(latest().protocols[1]).toBe("oriel.key.k2");
    latest().drop(1006);
    expect(statuses.at(-1)).toEqual({ kind: "retrying", delayMs: 2000 });
    await vi.advanceTimersByTimeAsync(2000);
    latest().open();
    latest().message(snapshot);
    latest().drop(VIEWER_CLOSE.shuttingDown);
    expect(statuses.at(-1)).toEqual({ kind: "retrying", delayMs: 1000 });
  });

  it("stops when the block closed", async () => {
    connect();
    latest().drop(VIEWER_CLOSE.blockClosed);
    expect(statuses.at(-1)).toEqual({ kind: "stopped", message: "This block closed." });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);
  });

  it("closes its socket with 1000 when stopped, and opens no other", async () => {
    const connection = connect();
    latest().drop(1006);
    await vi.advanceTimersByTimeAsync(1000);
    connection.stop();
    expect(latest().closedWith).toBe(VIEWER_CLOSE.pageClosed);
    latest().drop(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(2);
  });

  it("cancels a pending retry when stopped", async () => {
    const connection = connect();
    latest().drop(1006);
    connection.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);
  });
});
