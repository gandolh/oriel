// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionStatus } from "../../testing/events-socket";
import { resetAfterTest, setVisibility } from "../../testing/helpers";
import { useOpenSession } from "./useOpenSession";
import type { SessionsState } from "./useSessions";

let attach: { body: unknown; status: number };
let focused: boolean;

const seenCalls = () =>
  vi.mocked(fetch).mock.calls.filter(([path]) => typeof path === "string" && path.endsWith("/seen")).length;

function listed(...extra: Parameters<typeof sessionStatus>[1][]): SessionsState {
  return { status: "ok", sessions: [sessionStatus("s1", extra[0] ?? {})] };
}

function render(initial: SessionsState) {
  return renderHook(({ sessions }) => useOpenSession(sessions), { initialProps: { sessions: initial } });
}

async function openS1(result: { current: ReturnType<typeof useOpenSession> }) {
  act(() => result.current.open("s1"));
  await vi.waitFor(() => expect(result.current.state).toMatchObject({ status: "open" }));
}

describe("useOpenSession", () => {
  beforeEach(() => {
    attach = { body: { id: "s1", label: "work", blockId: "b1" }, status: 200 };
    focused = true;
    setVisibility("visible");
    vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        path.endsWith("/seen")
          ? Response.json(sessionStatus("s1"))
          : Response.json(attach.body, { status: attach.status }),
      ),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetAfterTest();
  });

  it("attaches the session and opens its focused block", async () => {
    const { result } = render(listed());
    act(() => result.current.open("s1"));
    expect(result.current.state).toEqual({ status: "opening", sessionId: "s1" });
    await vi.waitFor(() =>
      expect(result.current.state).toEqual({
        status: "open",
        block: { sessionId: "s1", label: "work", blockId: "b1" },
      }),
    );
    expect(fetch).toHaveBeenCalledWith("/api/sessions/s1/attach", expect.objectContaining({ method: "POST" }));
  });

  it("says so when the session has no block, or Oriel refused", async () => {
    attach = { body: { id: "s1", label: "work", blockId: null }, status: 200 };
    const { result } = render(listed());
    act(() => result.current.open("s1"));
    await vi.waitFor(() => expect(result.current.state).toMatchObject({ status: "failed", sessionId: "s1" }));
    attach = { body: { code: "not_found", message: "Rex has no such session" }, status: 404 };
    act(() => result.current.open("s1"));
    await vi.waitFor(() =>
      expect(result.current.state).toEqual({ status: "failed", sessionId: "s1", message: "Rex has no such session" }),
    );
    expect(seenCalls()).toBe(0);
  });

  it("says seen when it opens a session", async () => {
    const { result } = render(listed({ state: "done", unseen: true }));
    await openS1(result);
    await vi.waitFor(() => expect(seenCalls()).toBe(1));
    expect(fetch).toHaveBeenCalledWith("/api/sessions/s1/seen", expect.objectContaining({ method: "POST" }));
  });

  it("says seen at once when the open session finishes while the page is in front", async () => {
    const { result, rerender } = render(listed({ state: "working" }));
    await openS1(result);
    await vi.waitFor(() => expect(seenCalls()).toBe(1));
    rerender({ sessions: listed({ state: "done", unseen: true }) });
    await vi.waitFor(() => expect(seenCalls()).toBe(2));
  });

  it("waits for the page to come to the front when the session finishes behind it", async () => {
    const { result, rerender } = render(listed({ state: "working" }));
    await openS1(result);
    await vi.waitFor(() => expect(seenCalls()).toBe(1));
    setVisibility("hidden");
    rerender({ sessions: listed({ state: "done", unseen: true }) });
    focused = false;
    setVisibility("visible");
    await Promise.resolve();
    expect(seenCalls()).toBe(1);
    focused = true;
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await vi.waitFor(() => expect(seenCalls()).toBe(2));
  });

  it("says nothing for a finish in a session that isn't open", async () => {
    const { result, rerender } = render({
      status: "ok",
      sessions: [sessionStatus("s1"), sessionStatus("s2")],
    });
    await openS1(result);
    await vi.waitFor(() => expect(seenCalls()).toBe(1));
    rerender({ sessions: { status: "ok", sessions: [sessionStatus("s1"), sessionStatus("s2", { unseen: true })] } });
    await Promise.resolve();
    expect(seenCalls()).toBe(1);
  });

  it("drops a quiet attach's answer once another session is opened", async () => {
    const { result } = render(listed());
    await openS1(result);
    let answer: (response: Response) => void = () => {};
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const sameBlock = vi.fn();
    act(() => result.current.reattach("s1", sameBlock));
    attach = { body: { id: "s2", label: "play", blockId: "b3" }, status: 200 };
    act(() => result.current.open("s2"));
    await vi.waitFor(() => expect(result.current.state).toMatchObject({ status: "open" }));
    await act(async () => answer(Response.json({ id: "s1", label: "work", blockId: "b1" })));
    expect(result.current.state).toMatchObject({ block: { sessionId: "s2", blockId: "b3" } });
    expect(sameBlock).not.toHaveBeenCalled();
  });

  it("tells the caller when a quiet attach finds no block, and keeps the open one", async () => {
    const { result } = render(listed());
    await openS1(result);
    const before = result.current.state;
    attach = { body: { id: "s1", label: "renamed", blockId: null }, status: 200 };
    const told: string[] = [];
    const tell = (message: string) => told.push(message);
    const sameBlock = vi.fn();
    await act(async () => result.current.reattach("s1", sameBlock, tell));
    expect(told).toEqual(["This session has no block to show."]);
    expect(result.current.state).toBe(before);
    expect(sameBlock).not.toHaveBeenCalled();
  });

  it("tells the caller nothing when a quiet attach finds a block or is refused", async () => {
    const { result } = render(listed());
    await openS1(result);
    const told: string[] = [];
    const tell = (message: string) => told.push(message);
    await act(async () => result.current.reattach("s1", () => {}, tell));
    attach = { body: { code: "internal", message: "no" }, status: 500 };
    await act(async () => result.current.reattach("s1", () => {}, tell));
    expect(told).toEqual([]);
  });

  it("tells the caller nothing about a missing block once another session is opened", async () => {
    const { result } = render(listed());
    await openS1(result);
    let answer: (response: Response) => void = () => {};
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const told: string[] = [];
    act(() =>
      result.current.reattach(
        "s1",
        () => {},
        (message) => told.push(message),
      ),
    );
    attach = { body: { id: "s2", label: "play", blockId: "b3" }, status: 200 };
    await act(async () => result.current.open("s2"));
    await act(async () => answer(Response.json({ id: "s1", label: "work", blockId: null })));
    expect(told).toEqual([]);
    expect(result.current.state).toMatchObject({ block: { sessionId: "s2", blockId: "b3" } });
  });
});
