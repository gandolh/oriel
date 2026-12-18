import { describe, expect, it } from "vitest";
import { chooseAvatars, MAX_AVATARS } from "./choose";
import { status } from "./testing";

const at = (minute: number) => `2026-12-18T10:${String(minute).padStart(2, "0")}:00Z`;

describe("which sessions get an avatar", () => {
  it("is every session, in the feed's order, up to 12", () => {
    const sessions = Array.from({ length: MAX_AVATARS }, (_, n) => status(`s${n}`));
    expect(chooseAvatars(sessions).map((s) => s.id)).toEqual(sessions.map((s) => s.id));
  });

  it("past 12: blocked, in error, done and unseen, working, then the most recently updated", () => {
    const idle = Array.from({ length: 10 }, (_, n) => status(`idle${n}`, { updatedAt: at(n) }));
    const sessions = [
      ...idle,
      status("working", { state: "working", updatedAt: at(1) }),
      status("done", { state: "done", unseen: true, updatedAt: at(1) }),
      status("error", { state: "error", unseen: true, updatedAt: at(1) }),
      status("blocked", { state: "blocked", kind: "question", updatedAt: at(1) }),
      status("never", { updatedAt: null }),
    ];
    // The four that want the owner or work, then the eight idle ones updated last, in the feed's order.
    expect(chooseAvatars(sessions).map((s) => s.id)).toEqual([
      "idle2",
      "idle3",
      "idle4",
      "idle5",
      "idle6",
      "idle7",
      "idle8",
      "idle9",
      "working",
      "done",
      "error",
      "blocked",
    ]);
  });
});
