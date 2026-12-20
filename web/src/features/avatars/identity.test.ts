import { describe, expect, it } from "vitest";
import { avatarIdentity } from "./identity";

describe("an avatar's identity", () => {
  it("is the same for the same session every time", () => {
    const id = "4f1c2a9e-0b7d-4d2e-9f3a-6c8b1e2d3f40";
    expect(avatarIdentity(id)).toEqual(avatarIdentity(id));
    // Pinned: a change to the hash would give every session a new avatar.
    expect(avatarIdentity("work")).toEqual({ character: "walker", tint: "terracotta" });
    expect(avatarIdentity(id)).toEqual({ character: "walker", tint: "amber" });
  });

  it("gives every character and every tint to some sessions", () => {
    const seen = Array.from({ length: 200 }, (_, n) => avatarIdentity(`session-${n}`));
    expect(new Set(seen.map((one) => one.character))).toEqual(new Set(["walker", "hopper", "flyer"]));
    expect(new Set(seen.map((one) => one.tint))).toEqual(new Set(["terracotta", "amber", "blue", "green"]));
  });
});
