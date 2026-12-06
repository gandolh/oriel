import { createHmac } from "node:crypto";
import { KEY_HEADER } from "@oriel/shared";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { codeFor, OWNER_COOKIE, OWNER_KEY, ownerHeaders, pageHeaders } from "../../testing/access.js";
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

const exchange = (body: unknown) =>
  app.inject({
    method: "POST",
    url: "/api/session",
    headers: pageHeaders({ origin: TEST_ORIGIN, "content-type": "application/json" }),
    payload: JSON.stringify(body),
  });

const now = () => Math.floor(Date.now() / 1000);

describe("POST /api/session", () => {
  it("answers the key and sets the host-only cookie for a good code", async () => {
    const res = await exchange({ code: codeFor() });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ key: OWNER_KEY });
    const header = String(res.headers["set-cookie"]);
    expect(header).toBe(`${OWNER_COOKIE}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000`);
    expect(header).toMatch(/^oriel_7690=[A-Za-z0-9_-]{43};/);
    expect(header).not.toMatch(/Domain/i);
    expect(header).not.toContain(TEST_SECRET);
    expect(res.body).not.toContain(TEST_SECRET);
  });

  it("accepts a code once and refuses it the second time", async () => {
    const code = codeFor();
    expect((await exchange({ code })).statusCode).toBe(200);
    const again = await exchange({ code });
    expect(again.statusCode).toBe(401);
    expect(again.json()).toMatchObject({ code: "unauthorized" });
    expect(again.headers["set-cookie"]).toBeUndefined();
  });

  it("refuses an expired code, one too far ahead and one with a bad MAC", async () => {
    const [payload = "", mac = ""] = codeFor().split(".");
    const flipped = `${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`;
    const codes = [
      codeFor(now() - 301),
      codeFor(now() + 40),
      `${payload}.${flipped}`,
      `${payload}.`,
      `.${mac}`,
      payload,
      `${payload}.${mac}.${mac}`,
      "not a code",
    ];
    for (const code of codes) {
      const res = await exchange({ code });
      expect({ code, status: res.statusCode }).toEqual({ code, status: 401 });
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("accepts a code a few seconds either side of its window", async () => {
    expect((await exchange({ code: codeFor(now() - 290) })).statusCode).toBe(200);
    expect((await exchange({ code: codeFor(now() + 25) })).statusCode).toBe(200);
  });

  it("refuses a validly signed code whose payload is malformed", async () => {
    for (const text of ["abc", `${now() + 60}:short`, `x:${"A".repeat(22)}`]) {
      const payload = Buffer.from(text).toString("base64url");
      const mac = createHmac("sha256", TEST_SECRET).update(`oriel-link:${payload}`).digest("base64url");
      expect((await exchange({ code: `${payload}.${mac}` })).statusCode).toBe(401);
    }
  });

  it("refuses the old token form", async () => {
    const res = await exchange({ token: TEST_SECRET });
    expect(res.statusCode).toBe(400);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect((await exchange({ code: TEST_SECRET })).statusCode).toBe(401);
  });

  it("answers 400 for a body that is not a code", async () => {
    expect((await exchange({ code: "" })).statusCode).toBe(400);
    expect((await exchange({ code: 5 })).statusCode).toBe(400);
    expect((await exchange({ code: "x".repeat(300) })).statusCode).toBe(400);
    expect((await exchange({})).statusCode).toBe(400);
  });

  it("refuses a body over 1 KiB", async () => {
    const res = await exchange({ code: "x".repeat(4000) });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: "bad_request" });
  });

  it("needs the right Origin", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/session",
      headers: pageHeaders({ "content-type": "application/json" }),
      payload: JSON.stringify({ code: codeFor() }),
    });
    expect(res.statusCode).toBe(403);
  });

  it("leaves the master secret in no log line and no response body", async () => {
    const bodies = [
      await exchange({ code: codeFor() }),
      await exchange({ code: "a-wrong-code-that-must-not-be-logged" }),
      await exchange({ token: TEST_SECRET }),
      await exchange({ code: 7 }),
    ].map((res) => res.body);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of [...lines, ...bodies]) {
      expect(line).not.toContain(TEST_SECRET);
      expect(line).not.toContain("a-wrong-code-that-must-not-be-logged");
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

  it("says false with the cookie only, or the key only", async () => {
    const cookieOnly = ownerHeaders();
    delete cookieOnly[KEY_HEADER];
    expect((await app.inject({ method: "GET", url: "/api/session", headers: cookieOnly })).json()).toEqual({
      signedIn: false,
    });
    const keyOnly = ownerHeaders();
    delete keyOnly.cookie;
    expect((await app.inject({ method: "GET", url: "/api/session", headers: keyOnly })).json()).toEqual({
      signedIn: false,
    });
  });

  it("clears the cookie on DELETE", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/session", headers: ownerHeaders() });
    expect(res.statusCode).toBe(204);
    expect(String(res.headers["set-cookie"])).toBe("oriel_7690=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0");
  });
});
