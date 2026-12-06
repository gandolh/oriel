import type { FastifyInstance } from "fastify";
import { healthResponseSchema } from "@oriel/shared";
import { afterEach, describe, expect, it } from "vitest";
import { buildTestApp, TEST_VERSION } from "../../testing/buildTestApp.js";

let app: FastifyInstance;
afterEach(async () => {
  await app.close();
});

describe("GET /api/health", () => {
  it("answers ok with the version", async () => {
    app = await buildTestApp();
    const res = await app.inject({ method: "GET", url: "/api/health" });
    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json())).toEqual({ ok: true, version: TEST_VERSION });
  });

  it("answers 404 in the error body for an unknown API path", async () => {
    app = await buildTestApp();
    const res = await app.inject({ method: "GET", url: "/api/nothing" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: "not_found", message: "no route GET /api/nothing" });
  });

  it("answers 404 in the error body for a method the route does not take", async () => {
    app = await buildTestApp();
    const res = await app.inject({ method: "POST", url: "/api/health" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: "not_found", message: "no route POST /api/health" });
  });
});
