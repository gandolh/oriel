import { EVENTS_CLOSE } from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEventsSocket, sessionStatus } from "../../testing/events-socket";
import { EventsConnection, type EventsHandlers } from "./events-connection";

let heard: unknown[][];
let handlers: EventsHandlers;

function connect(): EventsConnection {
  const connection = new EventsConnection({
    url: "ws://oriel.localhost/api/events",
    protocols: () => ["oriel.events.v1", "oriel.key.k"],
    handlers,
    createSocket: FakeEventsSocket.create,
  });
  connection.start();
  return connection;
}

const socket = () => FakeEventsSocket.latest();

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventsSocket.opened = [];
  heard = [];
  handlers = {
    rex: (...args) => heard.push(["rex", ...args]),
    sessions: (...args) => heard.push(["sessions", ...args]),
    session: (...args) => heard.push(["session", ...args]),
    dropped: (...args) => heard.push(["dropped", ...args]),
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("EventsConnection", () => {
  it("opens with the protocols and hands on each message it can read", () => {
    connect();
    expect(socket().protocols).toEqual(["oriel.events.v1", "oriel.key.k"]);
    socket().send({ type: "rex", state: "ready" });
    socket().send({ type: "sessions", sessions: [sessionStatus("s1")] });
    socket().send({ type: "session", session: sessionStatus("s1", { state: "working" }) });
    socket().send({ type: "nonsense" });
    socket().onmessage?.(new MessageEvent("message", { data: "{not json" }));
    expect(heard.map(([kind]) => kind)).toEqual(["rex", "sessions", "session"]);
  });

  it("opens again after 1, 2, 4, then 10 seconds, and starts over once a message arrives", () => {
    connect();
    const delays: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      socket().drop();
      const last = heard.at(-1)?.[1] as { delayMs: number };
      delays.push(last.delayMs);
      vi.advanceTimersByTime(last.delayMs);
    }
    expect(delays).toEqual([1_000, 2_000, 4_000, 10_000, 10_000]);
    expect(FakeEventsSocket.opened).toHaveLength(6);
    socket().send({ type: "rex", state: "ready" });
    socket().drop(EVENTS_CLOSE.shuttingDown);
    expect(heard.at(-1)).toEqual(["dropped", { delayMs: 1_000 }]);
  });

  it("stops for good, with a message, when Oriel couldn't read the page or has too many sockets", () => {
    connect();
    socket().drop(EVENTS_CLOSE.tooManySockets);
    expect(heard.at(-1)?.[1]).toMatchObject({ message: expect.stringMatching(/Too many pages/) });
    vi.advanceTimersByTime(60_000);
    expect(FakeEventsSocket.opened).toHaveLength(1);
  });

  it("closes with 1000 when the page is done with it, and opens nothing more", () => {
    const connection = connect();
    socket().drop();
    connection.stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeEventsSocket.opened).toHaveLength(1);
    const second = connect();
    second.stop();
    expect(socket().closedWith).toBe(EVENTS_CLOSE.pageClosed);
  });
});
