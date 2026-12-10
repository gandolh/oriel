// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, resetAfterTest, setVisibility } from "../../testing/helpers";
import { useSessions } from "./useSessions";

let calls: number;
let down: boolean;

describe("useSessions", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    calls = 0;
    down = false;
    setVisibility("visible");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (down) throw new TypeError("Failed to fetch");
        return Response.json({ sessions: [{ id: "s1", label: "work" }] });
      }),
    );
  });

  afterEach(resetAfterTest);

  it("reads the list, then again every 5 seconds while the page is visible", async () => {
    const { result } = renderHook(() => useSessions());
    await advance(0);
    expect(result.current.state).toEqual({ status: "ok", sessions: [{ id: "s1", label: "work" }] });
    await advance(5_000);
    expect(calls).toBe(2);
    setVisibility("hidden");
    await advance(20_000);
    expect(calls).toBe(2);
    setVisibility("visible");
    await advance(0);
    expect(calls).toBe(3);
  });

  it("reads at once when asked, and says when Oriel can't be reached", async () => {
    const { result } = renderHook(() => useSessions());
    await advance(0);
    down = true;
    act(() => result.current.refresh());
    await advance(0);
    expect(calls).toBe(2);
    expect(result.current.state).toMatchObject({ status: "down" });
  });
});
