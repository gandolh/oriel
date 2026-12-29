import {
  EVENTS_CLOSE,
  eventsServerMessageSchema,
  type EventsServerMessage,
  type FeedSession,
  type SessionStatus,
  type SessionWindow,
} from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RexStatus } from "../../domain/rex/index.js";
import { EventsHub, type EventsSocket } from "./hub.js";

class FakeSocket implements EventsSocket {
  readonly sent: EventsServerMessage[] = [];
  readonly sentAt: number[] = [];
  closed: { code: number; reason: string } | null = null;
  /** When false, sends are never acknowledged: the page reads nothing. */
  reading = true;
  private readonly listeners = { message: [] as Array<() => void>, close: [] as Array<() => void> };

  send(data: string, callback: (err?: Error) => void): void {
    this.sent.push(eventsServerMessageSchema.parse(JSON.parse(data)));
    this.sentAt.push(Date.now());
    if (this.reading) callback();
  }

  close(code: number, reason: string): void {
    this.closed = { code, reason };
    for (const listener of this.listeners.close) listener();
  }

  on(event: "message" | "close", listener: () => void): void {
    this.listeners[event].push(listener);
  }

  message(): void {
    for (const listener of this.listeners.message) listener();
  }

  sessions(): FeedSession[] {
    return this.sent.flatMap((m) => (m.type === "session" ? [m.session] : []));
  }
}

const status = (id: string, extra: Partial<FeedSession> = {}): FeedSession => ({
  id,
  label: id,
  focusedTitle: "",
  state: "idle",
  kind: null,
  msg: null,
  progress: null,
  app: null,
  unseen: false,
  reporting: [],
  updatedAt: null,
  windows: [],
  ...extra,
});

const oneWindow = (label: string, title = ""): SessionWindow => ({
  id: "w1",
  label,
  title,
  active: true,
  focusedBlockId: "b1",
  layout: { type: "block", blockId: "b1" },
});

let list: FeedSession[];
let windows: Record<string, SessionWindow[]>;
let windowsListener: (sessionId: string) => void;
let listListener: (list: SessionStatus[]) => void;
let sessionListener: (status: SessionStatus) => void;
let stateListener: (status: RexStatus) => void;
let rexState: RexStatus;
let hub: EventsHub;

function makeHub(limits?: ConstructorParameters<typeof EventsHub>[0]["limits"]): EventsHub {
  return new EventsHub({
    status: {
      list: () => list,
      get: (id) => list.find((s) => s.id === id),
      windows: (id) => windows[id] ?? [],
      onWindowsChanged: (listener) => {
        windowsListener = listener;
        return () => undefined;
      },
      onListChanged: (listener) => {
        listListener = listener;
        return () => undefined;
      },
      onSessionChanged: (listener) => {
        sessionListener = listener;
        return () => undefined;
      },
    },
    rex: {
      getStatus: () => rexState,
      onState: (listener) => {
        stateListener = listener;
        return () => undefined;
      },
    },
    limits,
    now: () => Date.now(),
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-18T12:00:00Z") });
  list = [status("s1"), status("s2")];
  windows = {};
  rexState = { state: "ready", apiRevision: 31 };
  hub = makeHub();
});

afterEach(() => {
  hub.close();
  vi.useRealTimers();
});

describe("what a socket hears", () => {
  it("hears Rex's state, then the whole list, when it opens", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    expect(socket.sent).toEqual([
      { type: "rex", state: "ready" },
      { type: "sessions", sessions: list },
    ]);
  });

  it("hears Rex's state again only when it changes", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    stateListener({ state: "ready" });
    stateListener({ state: "rex-down" });
    stateListener({ state: "rex-down" });
    expect(socket.sent.slice(2)).toEqual([{ type: "rex", state: "rex-down" }]);
  });

  it("hears a session at most four times a second, the latest change winning", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    for (let i = 0; i <= 40; i += 1) {
      sessionListener(status("s1", { state: "working", progress: i }));
      vi.advanceTimersByTime(25);
    }
    vi.advanceTimersByTime(1_000);
    const heard = socket.sessions();
    const gaps = socket.sentAt.slice(3).map((at, i) => at - (socket.sentAt[i + 2] ?? 0));
    expect(heard).toHaveLength(6);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(250);
    expect(heard[0]?.progress).toBe(0);
    expect(heard.at(-1)?.progress).toBe(40);
  });

  it("hears window changes that come close together as one, the last", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    listListener(list);
    for (const label of ["one", "two", "three"]) {
      windows = { s1: [oneWindow(label)] };
      windowsListener("s1");
      vi.advanceTimersByTime(20);
    }
    vi.advanceTimersByTime(1_000);
    expect(socket.sessions().map((s) => s.windows.map((w) => w.label))).toEqual([["three"]]);
  });

  it("hears a change once when it is told as a status and as windows, and nothing when the windows stay", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    windows = { s1: [oneWindow("main", "vim")] };
    list = [status("s1", { focusedTitle: "vim" }), status("s2")];
    sessionListener(status("s1", { focusedTitle: "vim" }));
    windowsListener("s1");
    vi.advanceTimersByTime(1_000);
    windowsListener("s1");
    vi.advanceTimersByTime(1_000);
    expect(socket.sessions()).toEqual([status("s1", { focusedTitle: "vim", windows: [oneWindow("main", "vim")] })]);
  });

  it("keeps each session's pace apart", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    sessionListener(status("s1", { state: "working" }));
    sessionListener(status("s2", { state: "blocked", kind: "permission" }));
    expect(socket.sessions().map((s) => [s.id, s.state])).toEqual([
      ["s1", "working"],
      ["s2", "blocked"],
    ]);
    sessionListener(status("s1", { state: "done", unseen: true }));
    expect(socket.sessions()).toHaveLength(2);
    vi.advanceTimersByTime(250);
    expect(socket.sessions().at(-1)).toMatchObject({ id: "s1", state: "done" });
  });

  it("hears the whole list when it moves, which replaces a change still waiting", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    sessionListener(status("s1", { state: "working" }));
    sessionListener(status("s1", { state: "done", unseen: true }));
    list = [status("s1", { state: "done", unseen: true }), status("s2"), status("s3")];
    listListener(list);
    vi.advanceTimersByTime(1_000);
    expect(socket.sent.slice(2)).toEqual([
      { type: "session", session: status("s1", { state: "working" }) },
      { type: "sessions", sessions: list },
    ]);
  });
});

describe("closing a socket", () => {
  it("closes with 1008 when the page sends anything", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    socket.message();
    expect(socket.closed?.code).toBe(EVENTS_CLOSE.unreadable);
    expect(hub.count()).toBe(0);
  });

  it("refuses a socket past the cap with 4002", () => {
    hub.close();
    hub = makeHub({ sockets: 2 });
    const sockets = [new FakeSocket(), new FakeSocket(), new FakeSocket()];
    for (const socket of sockets) hub.connect(socket);
    expect(sockets.map((s) => s.closed?.code ?? null)).toEqual([null, null, EVENTS_CLOSE.tooManySockets]);
  });

  it("closes a socket the page stops reading with 4001", () => {
    hub.close();
    hub = makeHub({ queuedBytes: 2_000 });
    const slow = new FakeSocket();
    slow.reading = false;
    const quick = new FakeSocket();
    hub.connect(slow);
    hub.connect(quick);
    for (let i = 0; i < 40; i += 1) {
      sessionListener(status(`s${i}`, { msg: "x".repeat(100) }));
    }
    expect(slow.closed?.code).toBe(EVENTS_CLOSE.tooSlow);
    expect(quick.closed).toBeNull();
    expect(quick.sessions()).toHaveLength(40);
  });

  it("closes every socket with 1001 when Oriel shuts down, and refuses new ones", () => {
    const socket = new FakeSocket();
    hub.connect(socket);
    hub.close();
    const late = new FakeSocket();
    hub.connect(late);
    expect(socket.closed?.code).toBe(EVENTS_CLOSE.shuttingDown);
    expect(late.closed?.code).toBe(EVENTS_CLOSE.shuttingDown);
  });
});
