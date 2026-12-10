import { describe, expect, it } from "vitest";
import { SizeKeeper } from "./sizes";

describe("SizeKeeper", () => {
  it("asks for the pane's size once, and only when it differs from the block's", () => {
    const sizes = new SizeKeeper();
    expect(sizes.request()).toBeNull();
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 80, rows: 24 });
    expect(sizes.request()).toBeNull();
    sizes.setFitted({ cols: 100, rows: 30 });
    expect(sizes.request()).toEqual({ type: "resize", cols: 100, rows: 30 });
    expect(sizes.request()).toBeNull();
    sizes.setFitted({ cols: 100, rows: 30 });
    expect(sizes.request()).toBeNull();
    sizes.setFitted({ cols: 90, rows: 30 });
    expect(sizes.request()).toEqual({ type: "resize", cols: 90, rows: 30 });
  });

  it("claims the block before typing while the sizes differ, once per pair of sizes", () => {
    const sizes = new SizeKeeper();
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 100, rows: 30 });
    expect(sizes.beforeTyping()).toEqual({ type: "resize", cols: 100, rows: 30, claim: true });
    expect(sizes.beforeTyping()).toBeNull();
    sizes.setBlock({ cols: 120, rows: 40 });
    expect(sizes.beforeTyping()).toEqual({ type: "resize", cols: 100, rows: 30, claim: true });
    sizes.setBlock({ cols: 100, rows: 30 });
    expect(sizes.beforeTyping()).toBeNull();
    expect(sizes.blockSize()).toEqual({ cols: 100, rows: 30 });
  });

  it("does nothing before the block's size or the pane's is known", () => {
    const sizes = new SizeKeeper();
    sizes.setFitted({ cols: 100, rows: 30 });
    expect(sizes.beforeTyping()).toBeNull();
    sizes.setFitted(null);
    sizes.setBlock({ cols: 80, rows: 24 });
    expect(sizes.beforeTyping()).toBeNull();
    expect(sizes.request()).toBeNull();
  });

  it("asks and claims again after a fresh snapshot", () => {
    const sizes = new SizeKeeper();
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 100, rows: 30 });
    expect(sizes.request()).not.toBeNull();
    expect(sizes.beforeTyping()).not.toBeNull();
    sizes.restart({ cols: 80, rows: 24 });
    expect(sizes.request()).toEqual({ type: "resize", cols: 100, rows: 30 });
    expect(sizes.beforeTyping()).toEqual({ type: "resize", cols: 100, rows: 30, claim: true });
  });
});
