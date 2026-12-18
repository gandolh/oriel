import { describe, expect, it } from "vitest";
import { blockedMark, moodOf, SLEEP_AFTER_MS, tooltipLines } from "./mood";
import { status } from "./testing";

describe("an avatar's mood", () => {
  it("follows the session's state, and an unseen finish", () => {
    expect(moodOf(status("a"), 0)).toBe("wander");
    expect(moodOf(status("a", { state: "working" }), 0)).toBe("work");
    expect(moodOf(status("a", { state: "blocked", kind: "auth" }), 0)).toBe("blocked");
    expect(moodOf(status("a", { state: "done", unseen: true }), 0)).toBe("done");
    expect(moodOf(status("a", { state: "error", unseen: true }), 0)).toBe("error");
    expect(moodOf(status("a", { state: "done" }), 0)).toBe("wander");
  });

  it("sleeps after 10 minutes with no change, unless the program works", () => {
    expect(moodOf(status("a"), SLEEP_AFTER_MS - 1)).toBe("wander");
    expect(moodOf(status("a"), SLEEP_AFTER_MS)).toBe("sleep");
    expect(moodOf(status("a", { state: "working" }), SLEEP_AFTER_MS * 3)).toBe("work");
  });

  it("marks a blocked session by what it waits for", () => {
    expect(blockedMark("permission")).toBe("alert");
    expect(blockedMark("question")).toBe("ask");
    expect(blockedMark("auth")).toBe("key");
    expect(blockedMark(null)).toBe("alert");
  });

  it("shows the label, the title and the state with its message, shortened", () => {
    const long = "x".repeat(80);
    expect(
      tooltipLines(
        status("a", { label: "build", focusedTitle: "vim main.ts", state: "working", msg: "Running tests" }),
      ),
    ).toEqual(["build", "vim main.ts", "working · Running tests"]);
    const [label] = tooltipLines(status("a", { label: long }));
    expect(label).toHaveLength(48);
    expect(label?.endsWith("…")).toBe(true);
    expect(tooltipLines(status("a", { label: "b", state: "done", unseen: true }))).toEqual(["b", "done · unseen"]);
  });
});
