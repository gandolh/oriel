import { describe, expect, it } from "vitest";
import {
  VIEWER_MAX_SIZE,
  VIEWER_MAX_TEXT,
  viewerClientMessageSchema,
  viewerParamsSchema,
  viewerServerMessageSchema,
} from "./viewer.js";

const key = {
  key: "key_c",
  mods: "ctrl",
  consumed_mods: "",
  text: "",
  unshifted_codepoint: 99,
  composing: false,
  action: "press",
} as const;

describe("viewer messages from the page", () => {
  it("reads every kind", () => {
    for (const message of [
      { type: "input", data: "ls\r" },
      { type: "key", key },
      { type: "key", key, prefix: ["ctrl+b"] },
      { type: "paste", text: "echo hi\n" },
      { type: "resize", cols: 80, rows: 24 },
      { type: "resize", cols: 80, rows: 24, claim: true },
      { type: "focus", action: "in" },
      { type: "focus", action: "out" },
    ]) {
      expect(viewerClientMessageSchema.safeParse(message).success).toBe(true);
    }
  });

  it("refuses text past its bound, empty text and unknown kinds", () => {
    const refused = [
      { type: "input", data: "x".repeat(VIEWER_MAX_TEXT + 1) },
      { type: "paste", text: "x".repeat(VIEWER_MAX_TEXT + 1) },
      { type: "input", data: "" },
      { type: "focus" },
      { type: "focus", action: "blur" },
      {},
      "input",
    ];
    for (const message of refused) expect(viewerClientMessageSchema.safeParse(message).success).toBe(false);
  });

  it("bounds a resize to 1..1000 whole cells", () => {
    for (const [cols, rows] of [
      [0, 24],
      [80, 0],
      [VIEWER_MAX_SIZE + 1, 24],
      [80.5, 24],
    ]) {
      expect(viewerClientMessageSchema.safeParse({ type: "resize", cols, rows }).success).toBe(false);
    }
    expect(viewerClientMessageSchema.safeParse({ type: "resize", cols: 1000, rows: 1000 }).success).toBe(true);
  });

  it("checks a key's fields and bounds its prefix", () => {
    expect(viewerClientMessageSchema.safeParse({ type: "key", key: { ...key, action: "tap" } }).success).toBe(false);
    expect(viewerClientMessageSchema.safeParse({ type: "key", key: { ...key, key: "Key C" } }).success).toBe(false);
    expect(viewerClientMessageSchema.safeParse({ type: "key", key: { ...key, mods: "ctrl;rm" } }).success).toBe(false);
    const prefix = Array.from({ length: 9 }, () => "ctrl+b");
    expect(viewerClientMessageSchema.safeParse({ type: "key", key, prefix }).success).toBe(false);
  });
});

describe("the mouse and the wheel from the page", () => {
  const press = { type: "mouse", action: "press", button: "left", buttons: ["left"], x: 0, y: 0, mods: [] };
  const wheel = { type: "wheel", direction: "down", x: 999, y: 999, mods: ["ctrl", "alt"] };
  const reads = (message: unknown) => viewerClientMessageSchema.safeParse(message).success;

  it("reads a press, a release, a drag, a plain motion and a notch either way", () => {
    expect(reads(press)).toBe(true);
    expect(reads({ ...press, action: "release", buttons: [] })).toBe(true);
    expect(reads({ ...press, action: "motion", button: undefined, buttons: ["left", "right"] })).toBe(true);
    expect(reads({ ...press, action: "motion", button: undefined, buttons: [] })).toBe(true);
    expect(reads(wheel)).toBe(true);
    expect(reads({ ...wheel, direction: "up" })).toBe(true);
  });

  it("refuses a press or release without its button, and a motion that names one", () => {
    expect(reads({ ...press, button: undefined })).toBe(false);
    expect(reads({ ...press, action: "release", button: undefined })).toBe(false);
    expect(reads({ ...press, action: "motion" })).toBe(false);
  });

  it("takes only the three buttons and the four modifiers", () => {
    expect(reads({ ...press, button: "four" })).toBe(false);
    expect(reads({ ...press, buttons: ["back"] })).toBe(false);
    expect(reads({ ...press, buttons: ["left", "middle", "right", "left"] })).toBe(false);
    expect(reads({ ...press, mods: ["hyper"] })).toBe(false);
    expect(reads({ ...press, mods: "shift" })).toBe(false);
    expect(reads({ ...press, action: "click" })).toBe(false);
    expect(reads({ ...wheel, direction: "left" })).toBe(false);
  });

  it("bounds the cell to whole numbers 0..999", () => {
    for (const [x, y] of [
      [-1, 0],
      [0, -1],
      [VIEWER_MAX_SIZE, 0],
      [0, VIEWER_MAX_SIZE],
      [1.5, 0],
    ]) {
      expect(reads({ ...press, x, y })).toBe(false);
      expect(reads({ ...wheel, x, y })).toBe(false);
    }
  });
});

describe("viewer route parameters", () => {
  it("take Rex's ids and refuse a slash, a space or an empty id", () => {
    expect(viewerParamsSchema.safeParse({ sessionId: "session:0a-1", blockId: "block:0b-2" }).success).toBe(true);
    for (const sessionId of ["", "a/b", "a b", "x".repeat(201), "é"]) {
      expect(viewerParamsSchema.safeParse({ sessionId, blockId: "block:1" }).success).toBe(false);
    }
  });
});

describe("viewer messages from the server", () => {
  it("reads a snapshot with and without a theme", () => {
    const snapshot = { type: "snapshot", cols: 80, rows: 24, epoch: 1, data: "x", exitCode: null };
    expect(viewerServerMessageSchema.safeParse({ ...snapshot, theme: null }).success).toBe(true);
    const theme = { foreground: "#ffffff", background: null, cursor: null, palette: ["1=#ff0000"], scheme: "dark" };
    expect(viewerServerMessageSchema.safeParse({ ...snapshot, theme }).success).toBe(true);
  });
});
