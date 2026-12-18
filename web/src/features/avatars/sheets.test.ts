import { describe, expect, it } from "vitest";
import { sheetPixels } from "./sheets";
import { BODY_RAMP, PALETTE, TINTS } from "./sprites.generated";

const rgb = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

describe("a painted sheet", () => {
  it("swaps the body's ramp for the tint's, keeps the other colours, and leaves -1 transparent", () => {
    const [shade, base, highlight] = BODY_RAMP;
    const grid = [[shade, base, highlight, 0, -1]];
    const pixels = sheetPixels([grid], 5, "blue");
    const pixel = (x: number) => [...pixels.slice(x * 4, x * 4 + 4)];
    expect(pixel(0)).toEqual([...rgb(TINTS.blue[0]), 255]);
    expect(pixel(1)).toEqual([...rgb(TINTS.blue[1]), 255]);
    expect(pixel(2)).toEqual([...rgb(TINTS.blue[2]), 255]);
    expect(pixel(3)).toEqual([...rgb(PALETTE[0]), 255]);
    expect(pixel(4)).toEqual([0, 0, 0, 0]);
  });

  it("puts each grid beside the last, and leaves the marks untinted", () => {
    const pixels = sheetPixels([[[BODY_RAMP[1]]], [[0]]], 1, null);
    expect([...pixels]).toEqual([...rgb(PALETTE[BODY_RAMP[1]]), 255, ...rgb(PALETTE[0]), 255]);
  });
});
