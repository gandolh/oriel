import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("cn", () => {
  it("lets a later type size win over an earlier one", () => {
    expect(cn("text-small", "text-heading")).toBe("text-heading");
  });

  it("keeps a size and a colour, which are different groups", () => {
    expect(cn("text-small", "text-accent")).toBe("text-small text-accent");
  });

  it("lets a later radius or width win", () => {
    expect(cn("rounded-card", "rounded-control")).toBe("rounded-control");
    expect(cn("max-w-page", "max-w-full")).toBe("max-w-full");
  });
});
