import { describe, expect, it } from "vitest";
import { linkFromHash } from "./link";

describe("linkFromHash", () => {
  it("reads the code from the fragment", () => {
    expect(linkFromHash("#code=abc_DEF-123.xyz")).toEqual({ kind: "code", code: "abc_DEF-123.xyz" });
    expect(linkFromHash("#x=1&code=abc.def")).toEqual({ kind: "code", code: "abc.def" });
  });

  it("knows an old token link, without keeping the token", () => {
    expect(linkFromHash("#token=abc")).toEqual({ kind: "old" });
  });

  it("finds nothing in an empty or unrelated fragment", () => {
    expect(linkFromHash("")).toBeNull();
    expect(linkFromHash("#")).toBeNull();
    expect(linkFromHash("#code=")).toBeNull();
    expect(linkFromHash("#token=")).toBeNull();
    expect(linkFromHash("#section")).toBeNull();
  });
});
