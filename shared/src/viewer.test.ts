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
