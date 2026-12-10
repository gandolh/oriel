import { describe, expect, it } from "vitest";
import { buildTestApp } from "./testing/buildTestApp.js";

describe("buildApp", () => {
  it("closes the streams when the app closes", async () => {
    let closed = 0;
    const streams = {
      acquire: () => {
        throw new Error("not used");
      },
      close: () => (closed += 1),
    };
    const app = await buildTestApp({ streams });
    await app.close();
    expect(closed).toBe(1);
  });
});
