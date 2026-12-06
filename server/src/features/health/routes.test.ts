import type { FastifyInstance } from "fastify";
import { healthResponseSchema } from "@oriel/shared";
import { afterEach, describe, expect, it } from "vitest";
import { RexClient } from "../../domain/rex/index.js";
import { ownerHeaders, pageHeaders } from "../../testing/access.js";
import { FakeRex } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";
import { buildTestApp, TEST_VERSION } from "../../testing/buildTestApp.js";

let app: FastifyInstance;
afterEach(async () => {
  await app.close();
});

describe("GET /api/health", () => {
  it("answers ok with the version", async () => {
    app = await buildTestApp();
    const res = await app.inject({ method: "GET", url: "/api/health", headers: pageHeaders() });
    expect(res.statusCode).toBe(200);
    expect(healthResponseSchema.parse(res.json())).toEqual({
      ok: true,
      version: TEST_VERSION,
      rex: { state: "connecting" },
    });
  });

  it("reports Rex as ready with its API revision", async () => {
    const fake = new FakeRex();
    await fake.listen();
    const rex = new RexClient({ socketPath: fake.socketPath, version: TEST_VERSION });
    try {
      app = await buildTestApp({ rex });
      rex.start();
      await waitFor(() => rex.getStatus().state === "ready", "ready");
      const res = await app.inject({ method: "GET", url: "/api/health", headers: pageHeaders() });
      expect(healthResponseSchema.parse(res.json()).rex).toEqual({ state: "ready", apiRevision: 31 });
    } finally {
      await app.close();
      await fake.stop();
    }
  });

  it("reports Rex as down when its socket is missing", async () => {
    const fake = new FakeRex();
    const socketPath = await fake.reserve();
    const rex = new RexClient({ socketPath, version: TEST_VERSION });
    try {
      app = await buildTestApp({ rex });
      rex.start();
      await waitFor(() => rex.getStatus().state === "rex-down", "rex-down");
      const res = await app.inject({ method: "GET", url: "/api/health", headers: pageHeaders() });
      expect(healthResponseSchema.parse(res.json()).rex.state).toBe("rex-down");
    } finally {
      await app.close();
      await fake.stop();
    }
  });

  it("answers 404 in the error body for an unknown API path", async () => {
    app = await buildTestApp();
    const res = await app.inject({ method: "GET", url: "/api/nothing", headers: ownerHeaders() });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: "not_found", message: "no route GET /api/nothing" });
  });

  it("answers 404 in the error body for a method the route does not take", async () => {
    app = await buildTestApp();
    const res = await app.inject({ method: "POST", url: "/api/health", headers: ownerHeaders() });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: "not_found", message: "no route POST /api/health" });
  });
});
