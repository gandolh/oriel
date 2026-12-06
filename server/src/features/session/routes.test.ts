import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OWNER_COOKIE, ownerHeaders, pageHeaders } from "../../testing/access.js";
import { buildTestApp, TEST_ORIGIN, TEST_SECRET } from "../../testing/buildTestApp.js";

let app: FastifyInstance;
const lines: string[] = [];

beforeEach(async () => {
  lines.length = 0;
  app = await buildTestApp({
    logger: { level: "trace", stream: { write: (line: string) => void lines.push(line) } },
  });
});
afterEach(async () => {
  await app.close();
});

const exchange = (token: unknown) =>
  app.inject({
    method: "POST",
    url: "/api/session",
    headers: pageHeaders({ origin: TEST_ORIGIN, "content-type": "application/json" }),
    payload: JSON.stringify({ token }),
  });

describe("POST /api/session", () => {
  it("answers 204 and sets the host-only cookie for the right token", async () => {
    const res = await exchange(TEST_SECRET);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    const header = String(res.headers["set-cookie"]);
    expect(header).toBe(`${OWNER_COOKIE}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000`);
    expect(header).toMatch(/^oriel_7690=[A-Za-z0-9_-]{43};/);
    expect(header).not.toMatch(/Domain/i);
    expect(header).not.toContain(TEST_SECRET);
  });

  it("answers 401 with no cookie for a wrong token", async () => {
    for (const token of ["wrong", `${TEST_SECRET}x`, TEST_SECRET.slice(1), "x".repeat(200)]) {
      const res = await exchange(token);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: "unauthorized" });
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("answers 400 for a body that is not a token", async () => {
    expect((await exchange("")).statusCode).toBe(400);
    expect((await exchange(5)).statusCode).toBe(400);
    expect((await exchange("x".repeat(300))).statusCode).toBe(400);
    const missing = await app.inject({
      method: "POST",
      url: "/api/session",
      headers: pageHeaders({ origin: TEST_ORIGIN, "content-type": "application/json" }),
      payload: "{}",
    });
    expect(missing.statusCode).toBe(400);
  });

  it("refuses a body over 1 KiB", async () => {
    const res = await exchange("x".repeat(4000));
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: "bad_request" });
  });

  it("needs the right Origin", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/session",
      headers: pageHeaders({ "content-type": "application/json" }),
      payload: JSON.stringify({ token: TEST_SECRET }),
    });
    expect(res.statusCode).toBe(403);
  });

  it("leaves the token in no log line, for a right or a wrong token", async () => {
    await exchange(TEST_SECRET);
    await exchange("a-wrong-token-that-must-not-be-logged");
    await exchange(7);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(TEST_SECRET);
      expect(line).not.toContain("a-wrong-token-that-must-not-be-logged");
    }
  });
});

describe("GET and DELETE /api/session", () => {
  it("says whether the cookie is there", async () => {
    const out = await app.inject({ method: "GET", url: "/api/session", headers: pageHeaders() });
    expect(out.json()).toEqual({ signedIn: false });
    const signedIn = await app.inject({ method: "GET", url: "/api/session", headers: ownerHeaders() });
    expect(signedIn.json()).toEqual({ signedIn: true });
  });

  it("clears the cookie on DELETE", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/session", headers: ownerHeaders() });
    expect(res.statusCode).toBe(204);
    expect(String(res.headers["set-cookie"])).toBe("oriel_7690=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
  });
});
