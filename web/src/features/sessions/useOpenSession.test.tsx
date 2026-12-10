// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetAfterTest } from "../../testing/helpers";
import { useOpenSession } from "./useOpenSession";

function answer(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body, { status })),
  );
}

describe("useOpenSession", () => {
  afterEach(resetAfterTest);

  it("attaches the session and opens its focused block", async () => {
    answer({ id: "s1", label: "work", blockId: "b1" });
    const { result } = renderHook(() => useOpenSession());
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
    answer({ id: "s1", label: "work", blockId: null });
    const { result } = renderHook(() => useOpenSession());
    act(() => result.current.open("s1"));
    await vi.waitFor(() => expect(result.current.state).toMatchObject({ status: "failed", sessionId: "s1" }));
    answer({ code: "not_found", message: "Rex has no such session" }, 404);
    act(() => result.current.open("s1"));
    await vi.waitFor(() =>
      expect(result.current.state).toEqual({ status: "failed", sessionId: "s1", message: "Rex has no such session" }),
    );
  });
});
