import { describe, expect, it } from "vitest";
import { BACKOFF_BASE_MS, BACKOFF_MAX_MS, backoffDelayMs } from "./backoff.js";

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
