import { describe, expect, it } from "vitest";
import { BACKOFF_BASE_MS, BACKOFF_MAX_MS, backoffDelayMs, retryWithBackoff } from "./backoff.js";

describe("backoffDelayMs", () => {
  it("doubles from the base and stops at the cap", () => {
    const top = () => 0;
    expect(backoffDelayMs(0, top)).toBe(BACKOFF_BASE_MS);
    expect(backoffDelayMs(1, top)).toBe(BACKOFF_BASE_MS * 2);
    expect(backoffDelayMs(3, top)).toBe(BACKOFF_BASE_MS * 8);
    expect(backoffDelayMs(5, top)).toBe(BACKOFF_MAX_MS);
    expect(backoffDelayMs(1000, top)).toBe(BACKOFF_MAX_MS);
  });

  it("takes up to half off for jitter", () => {
    expect(backoffDelayMs(2, () => 0.999)).toBeGreaterThanOrEqual(1000);
    expect(backoffDelayMs(2, () => 0.999)).toBeLessThanOrEqual(1001);
  });
});

describe("retryWithBackoff", () => {
  it("runs again after each failure, waiting the backoff for that attempt", async () => {
    const waits: number[] = [];
    let runs = 0;
    const result = await retryWithBackoff(
      async () => {
        runs += 1;
        if (runs < 3) throw new Error("no");
        return "ok";
      },
      {
        signal: new AbortController().signal,
        backoff: (attempt) => {
          waits.push(attempt);
          return 1;
        },
      },
    );
    expect(result).toBe("ok");
    expect(waits).toEqual([0, 1]);
  });

  it("throws a failure that is not retryable, without running again", async () => {
    let runs = 0;
    await expect(
      retryWithBackoff(
        async () => {
          runs += 1;
          throw new Error("fatal");
        },
        { signal: new AbortController().signal, retryable: () => false, backoff: () => 1 },
      ),
    ).rejects.toThrow("fatal");
    expect(runs).toBe(1);
  });

  it("ends the wait when the signal aborts, and runs no more", async () => {
    const controller = new AbortController();
    let runs = 0;
    const pending = retryWithBackoff(
      async () => {
        runs += 1;
        throw new Error("no");
      },
      { signal: controller.signal, backoff: () => 60_000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    expect(await pending).toBeUndefined();
    expect(runs).toBe(1);
  });
});
