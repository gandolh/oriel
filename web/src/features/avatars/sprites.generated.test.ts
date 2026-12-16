import { describe, expect, it } from "vitest";
import { BODY_RAMP, CHARACTERS, MARKS, PALETTE, TINTS } from "./sprites.generated";

const frameNames = ["idle", "idle2", "move1", "move2", "move3", "move4", "held1", "held2", "land"];
const markNames = ["think1", "think2", "think3", "check", "alert", "ask", "key", "error", "sleep1", "sleep2", "heart"];

function cells(frame: readonly (readonly number[])[]): number[] {
  return frame.flat();
}

describe("avatar sprites", () => {
  it("draws nine 24 x 24 frames for each of the three characters", () => {
    expect(Object.keys(CHARACTERS)).toEqual(["walker", "hopper", "flyer"]);
    for (const [name, frames] of Object.entries(CHARACTERS)) {
      expect(Object.keys(frames), name).toEqual(frameNames);
      for (const [frame, rows] of Object.entries(frames)) {
        expect(rows.length, `${name} ${frame} rows`).toBe(24);
        for (const row of rows) expect(row.length, `${name} ${frame} row width`).toBe(24);
      }
    }
  });

  it("draws eleven 12 x 12 marks", () => {
    expect(Object.keys(MARKS)).toEqual(markNames);
    for (const [name, rows] of Object.entries(MARKS)) {
      expect(rows.length, name).toBe(12);
      for (const row of rows) expect(row.length, name).toBe(12);
    }
  });

  it("uses only transparent cells and palette indexes", () => {
    const frames = [...Object.values(CHARACTERS).flatMap((c) => Object.values(c)), ...Object.values(MARKS)];
    for (const frame of frames) {
      for (const cell of cells(frame)) {
        expect(Number.isInteger(cell)).toBe(true);
        expect(cell).toBeGreaterThanOrEqual(-1);
        expect(cell).toBeLessThan(PALETTE.length);
      }
    }
  });

  it("leaves the four corners of every character frame clear", () => {
    for (const [name, frames] of Object.entries(CHARACTERS)) {
      for (const [frame, rows] of Object.entries(frames)) {
        const corners = [rows[0]?.[0], rows[0]?.[23], rows[23]?.[0], rows[23]?.[23]];
        expect(corners, `${name} ${frame}`).toEqual([-1, -1, -1, -1]);
      }
    }
  });

  it("paints each character's body with its ramp, so a tint can swap it", () => {
    for (const [name, frames] of Object.entries(CHARACTERS)) {
      const used = new Set(cells(frames.idle));
      for (const index of BODY_RAMP) expect(used.has(index), `${name} uses ramp index ${index}`).toBe(true);
    }
  });

  it("offers four tints whose ramps are three colours each and differ from one another", () => {
    const ramps = Object.values(TINTS);
    expect(Object.keys(TINTS)).toEqual(["terracotta", "amber", "blue", "green"]);
    for (const ramp of ramps) expect(ramp).toHaveLength(3);
    expect(new Set(ramps.map((ramp) => ramp.join()))).toHaveProperty("size", 4);
    expect([...TINTS.terracotta]).toEqual(BODY_RAMP.map((index) => PALETTE[index]));
  });
});
