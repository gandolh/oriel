// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useHealth } from "./useHealth";

let rex: string;
let calls: number;

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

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
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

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
    await advance(30_000);
    expect(calls).toBe(1);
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
