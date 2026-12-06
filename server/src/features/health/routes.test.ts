import type { FastifyInstance } from "fastify";
import { CHALLENGE_HEADER, healthResponseSchema, PROOF_HEADER } from "@oriel/shared";
import { afterEach, describe, expect, it } from "vitest";
import { RexClient } from "../../domain/rex/index.js";
import { createHmac } from "node:crypto";
import { ownerHeaders, pageHeaders } from "../../testing/access.js";
import { FakeRex } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";
import { buildTestApp, TEST_PORT, TEST_SECRET, TEST_VERSION } from "../../testing/buildTestApp.js";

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

  it("proves its identity for a valid challenge, bound to its public port and to * for a connection with no loopback address", async () => {
    app = await buildTestApp();
    const challenge = "A".repeat(16);
    const res = await app.inject({
      method: "GET",
      url: "/api/health",
      headers: pageHeaders({ [CHALLENGE_HEADER]: challenge }),
    });
    const expected = createHmac("sha256", TEST_SECRET)
      .update(`oriel-identity:${challenge}:${TEST_PORT}:*`)
      .digest("base64url");
    expect(res.headers[PROOF_HEADER]).toBe(expected);
    expect(res.body).not.toContain(TEST_SECRET);
  });

  it("answers no proof without a valid challenge", async () => {
    app = await buildTestApp();
    for (const challenge of [
      undefined,
      "short",
      "A".repeat(15),
      "A".repeat(129),
      `${"A".repeat(16)}!`,
      "a b".repeat(8),
    ]) {
      const headers = challenge === undefined ? pageHeaders() : pageHeaders({ [CHALLENGE_HEADER]: challenge });
      const res = await app.inject({ method: "GET", url: "/api/health", headers });
      expect(res.headers[PROOF_HEADER]).toBeUndefined();
    }
    const longest = await app.inject({
      method: "GET",
      url: "/api/health",
      headers: pageHeaders({ [CHALLENGE_HEADER]: "B".repeat(128) }),
    });
    expect(longest.headers[PROOF_HEADER]).toBeDefined();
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
