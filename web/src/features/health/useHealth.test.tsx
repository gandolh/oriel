// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advance, resetAfterTest, setVisibility } from "../../testing/helpers";
import { useHealth } from "./useHealth";

let rex: string;
let calls: number;

describe("useHealth", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rex = "connecting";
    calls = 0;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        return Response.json({ ok: true, version: "1.0.0", rex: { state: rex } });
      }),
    );
  });
  afterEach(resetAfterTest);

  it("asks again every 10 seconds, so a page opened while Rex starts sees it become ready", async () => {
    const { result } = renderHook(() => useHealth());
    await advance(0);
    expect(result.current).toEqual({ status: "ok", version: "1.0.0", rex: "connecting" });
    rex = "ready";
    await advance(10_000);
    expect(result.current).toEqual({ status: "ok", version: "1.0.0", rex: "ready" });
  });

  it("skips the hidden tab's turns and asks as soon as the tab is visible again", async () => {
    renderHook(() => useHealth());
    await advance(0);
    expect(calls).toBe(1);
    setVisibility("hidden");
    expect(vi.getTimerCount()).toBe(0);
    await advance(30_000);
    expect(calls).toBe(1);
    setVisibility("visible");
    await advance(0);
    expect(calls).toBe(2);
    await advance(10_000);
    expect(calls).toBe(3);
  });

  it("waits for an answer slower than 10 seconds, then asks again 10 seconds after it", async () => {
    let delay = 15_000;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, delay));
        return Response.json({ ok: true, version: "1.0.0", rex: { state: rex } });
      }),
    );
    const { result } = renderHook(() => useHealth());
    await advance(10_000);
    expect(calls).toBe(1);
    expect(result.current).toEqual({ status: "loading" });
    await advance(5_000);
    expect(result.current).toEqual({ status: "ok", version: "1.0.0", rex: "connecting" });
    delay = 0;
    await advance(9_999);
    expect(calls).toBe(1);
    await advance(1);
    expect(calls).toBe(2);
  });

  it("gives up on an answer that hasn't come after 30 seconds and asks again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) await new Promise(() => undefined);
        return Response.json({ ok: true, version: "1.0.0", rex: { state: rex } });
      }),
    );
    const { result } = renderHook(() => useHealth());
    await advance(29_999);
    expect(calls).toBe(1);
    expect(result.current).toEqual({ status: "loading" });
    await advance(1);
    expect(calls).toBe(2);
    expect(result.current).toEqual({ status: "ok", version: "1.0.0", rex: "connecting" });
  });

  it("asks at once when the tab is shown with an answer still pending, and follows the new answer", async () => {
    const delays = [15_000, 1_000];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        const answer = rex;
        await new Promise((resolve) => setTimeout(resolve, delays.shift() ?? 0));
        return Response.json({ ok: true, version: "1.0.0", rex: { state: answer } });
      }),
    );
    const { result } = renderHook(() => useHealth());
    setVisibility("hidden");
    await advance(1_000);
    rex = "ready";
    setVisibility("visible");
    await advance(0);
    expect(calls).toBe(2);
    await advance(1_000);
    expect(result.current).toEqual({ status: "ok", version: "1.0.0", rex: "ready" });
    await advance(14_000);
    expect(result.current).toEqual({ status: "ok", version: "1.0.0", rex: "ready" });
  });

  it("schedules nothing for an answer that arrives in a hidden tab, and asks once it is visible", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        return Response.json({ ok: true, version: "1.0.0", rex: { state: rex } });
      }),
    );
    renderHook(() => useHealth());
    setVisibility("hidden");
    await advance(1_000);
    expect(calls).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    setVisibility("visible");
    await advance(0);
    expect(calls).toBe(2);
  });

  it("stops asking once unmounted", async () => {
    const { unmount } = renderHook(() => useHealth());
    await advance(0);
    unmount();
    setVisibility("visible");
    await advance(30_000);
    expect(calls).toBe(1);
  });
});
