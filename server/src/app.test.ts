import { describe, expect, it } from "vitest";
import { buildTestApp } from "./testing/buildTestApp.js";

describe("buildApp", () => {
  it("closes the streams when the app closes", async () => {
    let closed = 0;
    const app = await buildTestApp({ streams: { close: () => (closed += 1) } });
    await app.close();
    expect(closed).toBe(1);
  });
});
