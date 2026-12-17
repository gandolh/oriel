import { describe, expect, it } from "vitest";
import { refusal } from "./limits";

describe("refusal", () => {
  it("lets 32 KiB of plain text through", () => {
    expect(refusal("a".repeat(32 * 1024))).toBeNull();
  });

  it("refuses one byte more, saying how large the text is", () => {
    expect(refusal("a".repeat(32 * 1024 + 1))).toBe(
      "Not sent: the text is 32.1 KiB, and the box sends at most 32 KiB at once.",
    );
  });

  it("counts the text as UTF-8, not as characters", () => {
    // 16,385 characters of two bytes each: 32,770 bytes.
    expect(refusal("é".repeat(16_385))).toBe(
      "Not sent: the text is 32.1 KiB, and the box sends at most 32 KiB at once.",
    );
  });

  it("refuses a text whose escaped message would be over 64 KiB", () => {
    // Each line break is escaped to two bytes: 65,536 bytes, plus 26 for {"type":"paste","text":""}.
    expect(refusal("\n".repeat(32 * 1024))).toBe(
      "Not sent: with its line breaks, quotes and backslashes escaped, the text takes 64.1 KiB on its way, over the 64 KiB limit.",
    );
  });

  it("lets a message of exactly 64 KiB through", () => {
    // 32,755 line breaks escaped are 65,510 bytes, and the message around them 26 more: 65,536.
    expect(refusal("\n".repeat(32_755))).toBeNull();
    expect(refusal("\n".repeat(32_756))).not.toBeNull();
  });
});
