import { describe, expect, it } from "vitest";
import { sameScreen, screenTail } from "./screen-text.js";

describe("screenTail", () => {
  it("drops trailing empty lines and trailing spaces, then keeps the last rows", () => {
    expect(screenTail(["a  ", "b", "", "  ", ""], 5)).toEqual(["a", "b"]);
    expect(screenTail(["1", "2", "3", "4"], 2)).toEqual(["3", "4"]);
  });
});

describe("sameScreen", () => {
  it("treats a screen that is not full as equal to Rex's trimmed text", () => {
    const mirror = ["$ ls", "file", "$", "", "", "", "", ""];
    expect(sameScreen(mirror, "$ ls\nfile\n$", 8)).toBe(true);
    expect(sameScreen(mirror, "$ ls\nfile\n$\n", 8)).toBe(true);
  });

  it("compares the last rows when scrollback came first", () => {
    const mirror = ["old1", "old2", "a", "b", "c"];
    expect(sameScreen(mirror, "older\nold1\nold2\na\nb\nc", 3)).toBe(true);
    expect(sameScreen(mirror, "old1\nold2\na\nb\nx", 3)).toBe(false);
  });

  it("finds a real difference", () => {
    expect(sameScreen(["a", "b"], "a\nc", 2)).toBe(false);
    expect(sameScreen(["a"], "a\nb", 2)).toBe(false);
  });
});
