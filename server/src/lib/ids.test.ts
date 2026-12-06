import { describe, expect, it } from "vitest";
import { createIdMaker } from "./ids.js";
import { messageBytes } from "./message-size.js";

describe("createIdMaker", () => {
  it("never repeats an id", () => {
    const next = createIdMaker();
    expect(new Set([next(), next(), next()]).size).toBe(3);
  });
});

describe("messageBytes", () => {
  it("counts bytes, not characters", () => {
    expect(messageBytes("abc")).toBe(3);
    expect(messageBytes("é")).toBe(2);
  });
});
