// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEventsSocket, sessionStatus } from "../../testing/events-socket";
import { advance, resetAfterTest } from "../../testing/helpers";
import { useSessions } from "./useSessions";

const socket = () => FakeEventsSocket.latest();

function render() {
  return renderHook(() => useSessions(FakeEventsSocket.create));
}

describe("useSessions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEventsSocket.opened = [];
    window.localStorage.setItem("oriel.key", "k");
  });

  afterEach(() => {
    window.localStorage.clear();
    resetAfterTest();
  });

  it("opens the events socket with the key, then shows the list and each change", () => {
    const { result } = render();
    expect(result.current).toEqual({ status: "loading" });
    expect(socket().url).toMatch(/^ws:\/\/[^/]+\/api\/events$/);
    expect(socket().protocols).toEqual(["oriel.events.v1", "oriel.key.k"]);
    socket().send({ type: "rex", state: "ready" });
    socket().send({ type: "sessions", sessions: [sessionStatus("s1"), sessionStatus("s2")] });
    socket().send({ type: "session", session: sessionStatus("s2", { state: "blocked", kind: "question" }) });
    expect(result.current).toEqual({
      status: "ok",
      sessions: [sessionStatus("s1"), sessionStatus("s2", { state: "blocked", kind: "question" })],
    });
  });

  it("keeps each session's windows beside its status, and takes their changes", () => {
    const { result } = render();
    const main = { id: "w1", label: "main", title: "vim", active: true, focusedBlockId: "b1", layout: null };
    const logs = { ...main, id: "w2", label: "logs", active: false };
    socket().send({ type: "sessions", sessions: [sessionStatus("s1", { windows: [main] }), sessionStatus("s2")] });
    expect(result.current).toEqual({
      status: "ok",
      sessions: [sessionStatus("s1", { windows: [main] }), sessionStatus("s2")],
    });
    socket().send({ type: "session", session: sessionStatus("s1", { windows: [main, logs] }) });
    expect(result.current).toMatchObject({ sessions: [{ id: "s1", windows: [main, logs] }, { windows: [] }] });
  });

  it("reads a newer server's messages without what it doesn't know", () => {
    const { result } = render();
    const main = { id: "w1", label: "main", title: "vim", active: true, focusedBlockId: "b1", layout: null };
    const newer = { ...sessionStatus("s1"), windows: [{ ...main, colour: "red" }], folder: "work" };
    socket().send({ type: "sessions", sessions: [newer] });
    socket().send({ type: "folders", folders: ["work"] });
    expect(result.current).toEqual({ status: "ok", sessions: [sessionStatus("s1", { windows: [main] })] });
  });

  it("keeps the last list while it reconnects, after 1 second, then 2", async () => {
    const { result } = render();
    socket().send({ type: "sessions", sessions: [sessionStatus("s1")] });
    socket().drop();
    expect(result.current).toEqual({ status: "ok", sessions: [sessionStatus("s1")] });
    await advance(999);
    expect(FakeEventsSocket.opened).toHaveLength(1);
    await advance(1);
    expect(FakeEventsSocket.opened).toHaveLength(2);
    socket().drop();
    await advance(2_000);
    expect(FakeEventsSocket.opened).toHaveLength(3);
    socket().send({ type: "sessions", sessions: [sessionStatus("s1"), sessionStatus("s3")] });
    expect(result.current).toMatchObject({ status: "ok", sessions: [{ id: "s1" }, { id: "s3" }] });
  });

  it("says when Oriel can't be reached before any list came, and when Rex is down", async () => {
    const { result } = render();
    socket().drop();
    expect(result.current).toMatchObject({ status: "down", message: expect.stringMatching(/Can't reach Oriel/) });
    await advance(1_000);
    socket().send({ type: "rex", state: "rex-down" });
    expect(result.current).toMatchObject({ status: "down", message: expect.stringMatching(/Rex is not connected/) });
  });

  it("closes the socket when the page is done with it", () => {
    const { unmount } = render();
    unmount();
    expect(socket().closedWith).toBe(1000);
  });
});
