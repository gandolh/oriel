import { describe, expect, it } from "vitest";
import { createSessionBodySchema, renameWindowBodySchema, SESSION_LABEL_MAX, WINDOW_LABEL_MAX } from "./sessions.js";

const key = "k".repeat(24);

describe("making a session", () => {
  it("takes an optional label, trimmed", () => {
    expect(createSessionBodySchema.parse({ idempotencyKey: key })).toEqual({ idempotencyKey: key });
    expect(createSessionBodySchema.parse({ label: "  work  ", idempotencyKey: key })).toEqual({
      label: "work",
      idempotencyKey: key,
    });
  });

  it("refuses a long label and a key that is short, long or not plain", () => {
    for (const body of [
      { label: "x".repeat(SESSION_LABEL_MAX + 1), idempotencyKey: key },
      { idempotencyKey: "short" },
      { idempotencyKey: "k".repeat(129) },
      { idempotencyKey: `${key}/` },
      {},
    ]) {
      expect(createSessionBodySchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("naming a window", () => {
  it("trims the label and takes an empty one", () => {
    expect(renameWindowBodySchema.parse({ label: "  build \n" })).toEqual({ label: "build" });
    expect(renameWindowBodySchema.parse({ label: "  " })).toEqual({ label: "" });
    expect(renameWindowBodySchema.parse({ label: "ș 漢 ✿" })).toEqual({ label: "ș 漢 ✿" });
  });

  it("refuses what Rex refuses: a long label and a control character", () => {
    for (const label of ["x".repeat(WINDOW_LABEL_MAX + 1), "a\u0007b", "a\u001b[31mb", "a\u009bb", "a\nb"]) {
      expect(renameWindowBodySchema.safeParse({ label }).success).toBe(false);
    }
  });
});
