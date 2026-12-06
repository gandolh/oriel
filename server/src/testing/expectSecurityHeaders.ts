import { expect } from "vitest";

export function expectSecurityHeaders(headers: Record<string, unknown>, policy?: string): void {
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["content-security-policy"]).toEqual(policy ?? expect.stringContaining("default-src 'self'"));
}
