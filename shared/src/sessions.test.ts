import { describe, expect, it } from "vitest";
import { createSessionBodySchema, SESSION_LABEL_MAX } from "./sessions.js";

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
