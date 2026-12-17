import { describe, expect, it } from "vitest";
import { HistoryWalk, onFirstLine, onLastLine, remember, sentTexts } from "./history";

describe("the sent texts", () => {
  it("are kept per session, newest last, a repeat of the last one kept once", () => {
    remember("kept-a", "ls");
    remember("kept-a", "ls");
    remember("kept-a", "pwd");
    remember("kept-b", "whoami");
    expect(sentTexts("kept-a")).toEqual(["ls", "pwd"]);
    expect(sentTexts("kept-b")).toEqual(["whoami"]);
    expect(sentTexts("kept-c")).toEqual([]);
  });

  it("keep the newest 100", () => {
    for (let n = 0; n < 105; n += 1) remember("kept-many", `echo ${n}`);
    const sent = sentTexts("kept-many");
    expect(sent).toHaveLength(100);
    expect(sent[0]).toBe("echo 5");
    expect(sent.at(-1)).toBe("echo 104");
  });
});

describe("HistoryWalk", () => {
  it("steps back from the draft, forward again, and gives the draft back past the newest", () => {
    remember("walk-a", "one");
    remember("walk-a", "two");
    const walk = new HistoryWalk("walk-a");
    expect(walk.newer()).toBeNull();
    expect(walk.older("half written")).toBe("two");
    expect(walk.older("two")).toBe("one");
    expect(walk.older("one")).toBeNull();
    expect(walk.newer()).toBe("two");
    expect(walk.newer()).toBe("half written");
    expect(walk.newer()).toBeNull();
  });

  it("starts from the newest again after a restart", () => {
    remember("walk-b", "one");
    remember("walk-b", "two");
    const walk = new HistoryWalk("walk-b");
    walk.older("");
    walk.older("");
    walk.restart();
    expect(walk.older("")).toBe("two");
  });
});

describe("the caret's line", () => {
  it("is the first line with no line break before it, the last with none after it", () => {
    const text = "first\nsecond";
    expect(onFirstLine(text, 3, 3)).toBe(true);
    expect(onLastLine(text, 3, 3)).toBe(false);
    expect(onFirstLine(text, 8, 8)).toBe(false);
    expect(onLastLine(text, 8, 8)).toBe(true);
  });

  it("is neither with text selected", () => {
    expect(onFirstLine("one line", 0, 3)).toBe(false);
    expect(onLastLine("one line", 0, 3)).toBe(false);
  });
});
