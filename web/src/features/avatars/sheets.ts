import type { Character, Tint } from "./identity";
import type { MarkName } from "./mood";
import type { FrameName } from "./pose";
import { BODY_RAMP, CHARACTERS, MARKS, PALETTE, TINTS } from "./sprites.generated";

type Grid = readonly (readonly number[])[];

/** The frames in a character's sheet, left to right, and the marks in theirs. */
export const FRAME_ORDER = Object.keys(CHARACTERS.walker) as FrameName[];
export const MARK_ORDER = Object.keys(MARKS) as MarkName[];

const FRAME = 24;
const MARK = 12;

/** The palette with the body's ramp swapped for the tint's, as `[r, g, b]`. */
function colours(tint: Tint | null): [number, number, number][] {
  return PALETTE.map((hex, index) => {
    const ramp = BODY_RAMP.indexOf(index as (typeof BODY_RAMP)[number]);
    const colour = tint !== null && ramp >= 0 ? (TINTS[tint][ramp] ?? hex) : hex;
    return [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16)) as [number, number, number];
  });
}

/** Grids side by side, as RGBA pixels; a -1 cell stays transparent. */
export function sheetPixels(grids: readonly Grid[], size: number, tint: Tint | null): Uint8ClampedArray<ArrayBuffer> {
  const palette = colours(tint);
  const width = size * grids.length;
  const pixels = new Uint8ClampedArray(width * size * 4);
  grids.forEach((grid, frame) => {
    grid.forEach((row, y) => {
      row.forEach((cell, x) => {
        const colour = palette[cell];
        if (!colour) return;
        const at = (y * width + frame * size + x) * 4;
        pixels.set([...colour, 255], at);
      });
    });
  });
  return pixels;
}

/** Paints pixels on a canvas once and keeps it as a PNG data URL; empty where the browser can't paint. */
function paint(pixels: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas.toDataURL("image/png");
}

const painted = new Map<string, string>();

function once(key: string, make: () => string): string {
  let url = painted.get(key);
  if (url === undefined) {
    url = make();
    painted.set(key, url);
  }
  return url;
}

/** A character's nine frames in one tint, side by side, 24 px each. */
export function characterSheet(character: Character, tint: Tint): string {
  const grids = FRAME_ORDER.map((frame) => CHARACTERS[character][frame]);
  return once(`${character}/${tint}`, () => paint(sheetPixels(grids, FRAME, tint), FRAME * grids.length, FRAME));
}

/** The eleven marks, side by side, 12 px each, never tinted. */
export function marksSheet(): string {
  const grids = MARK_ORDER.map((mark) => MARKS[mark]);
  return once("marks", () => paint(sheetPixels(grids, MARK, null), MARK * grids.length, MARK));
}
