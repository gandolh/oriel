import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { KEY_HEADER, KEY_PROTOCOL_PREFIX } from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OWNER_KEY, ownerHeaders, pageHeaders } from "../testing/access.js";
import { buildTestApp, TEST_ORIGIN, TEST_PORT } from "../testing/buildTestApp.js";

let app: FastifyInstance;
let webDist: string;

beforeEach(async () => {
  webDist = mkdtempSync(join(tmpdir(), "oriel-access-"));
  writeFileSync(join(webDist, "index.html"), "<!doctype html><title>Oriel</title>");
  app = await buildTestApp({ webDist });
  app.get("/api/private", async () => ({ secret: "data" }));
  app.post("/api/private", async () => ({ changed: true }));
});

afterEach(async () => {
  await app.close();
  rmSync(webDist, { recursive: true, force: true });
});

const get = (url: string, headers: Record<string, string>) => app.inject({ method: "GET", url, headers });

describe("the Host check", () => {
  it.each([
    ["a wrong port", `oriel.localhost:${TEST_PORT + 1}`],
    ["a wrong name", `evil.example:${TEST_PORT}`],
    ["a lookalike", `oriel.localhost.evil.example:${TEST_PORT}`],
    ["no port", "oriel.localhost"],
    ["another case", `Oriel.localhost:${TEST_PORT}`],
  ])("refuses %s with 421", async (_label, host) => {
    const res = await get("/", { host });
    expect(res.statusCode).toBe(421);
    expect(res.json()).toMatchObject({ code: "misdirected" });
  });

  it("refuses a request with no Host header", async () => {
    const res = await app.inject({ method: "GET", url: "/", headers: { host: "" } });
    expect(res.statusCode).toBe(421);
  });

  it.each(["127.0.0.1", "localhost"])("redirects a page load on %s to oriel.localhost with 308", async (name) => {
    const res = await get("/some/page?x=1", { host: `${name}:${TEST_PORT}` });
    expect(res.statusCode).toBe(308);
    expect(res.headers.location).toBe(`${TEST_ORIGIN}/some/page?x=1`);
    const head = await app.inject({ method: "HEAD", url: "/", headers: { host: `${name}:${TEST_PORT}` } });
    expect(head.statusCode).toBe(308);
  });

  it.each(["127.0.0.1", "localhost"])("refuses an API call on %s with 421", async (name) => {
    const host = `${name}:${TEST_PORT}`;
    expect((await get("/api/private", { host })).statusCode).toBe(421);
    expect((await get("/api/session", { host })).statusCode).toBe(421);
    expect((await get("/%61pi/session", { host })).statusCode).toBe(421);
    expect((await app.inject({ method: "POST", url: "/api/private", headers: { host } })).statusCode).toBe(421);
  });

  it.each(["127.0.0.1", "localhost"])("answers GET /api/health on %s", async (name) => {
    const res = await get("/api/health", { host: `${name}:${TEST_PORT}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
  });

  it("does not open the health exception to a wrong name", async () => {
    expect((await get("/api/health", { host: "evil.example:7690" })).statusCode).toBe(421);
    expect((await get("/api/health", { host: "127.0.0.1:1" })).statusCode).toBe(421);
  });
});

describe("the Origin check", () => {
  it("refuses a state-changing request without the right Origin with 403", async () => {
    const wrong = [undefined, "http://evil.example", "http://127.0.0.1:7690", `${TEST_ORIGIN}/`, "null"];
    for (const origin of wrong) {
      const headers = ownerHeaders();
      if (origin === undefined) delete headers.origin;
      else headers.origin = origin;
      const res = await app.inject({ method: "POST", url: "/api/private", headers });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: "forbidden" });
    }
    const del = await app.inject({ method: "DELETE", url: "/api/session", headers: ownerHeaders({ origin: "x" }) });
    expect(del.statusCode).toBe(403);
  });

  it("refuses a WebSocket upgrade without the right Origin with 403", async () => {
    const upgrade = { connection: "Upgrade", upgrade: "websocket" };
    const bad = await get("/api/private", ownerHeaders({ ...upgrade, origin: "http://evil.example" }));
    expect(bad.statusCode).toBe(403);
    const none = ownerHeaders(upgrade);
    delete none.origin;
    expect((await get("/api/private", none)).statusCode).toBe(403);
    expect((await get("/api/private", ownerHeaders(upgrade))).statusCode).toBe(200);
  });

  it("takes the key from a protocol entry on an upgrade, with the cookie", async () => {
    const upgrade = { connection: "Upgrade", upgrade: "websocket" };
    const headers = ownerHeaders(upgrade);
    delete headers[KEY_HEADER];
    const entry = `${KEY_PROTOCOL_PREFIX}${OWNER_KEY}`;
    const withEntry: Record<string, string> = { ...headers, "sec-websocket-protocol": `other, ${entry}` };
    expect((await get("/api/private", withEntry)).statusCode).toBe(200);
    expect((await get("/api/private", headers)).statusCode).toBe(401);
    const wrong = { ...headers, "sec-websocket-protocol": `${KEY_PROTOCOL_PREFIX}wrong` };
    expect((await get("/api/private", wrong)).statusCode).toBe(401);
    const { cookie: _cookie, ...noCookie } = withEntry;
    expect((await get("/api/private", noCookie)).statusCode).toBe(401);
  });

  it("ignores the protocol entry on a request that is not an upgrade", async () => {
    const headers = ownerHeaders({ "sec-websocket-protocol": `${KEY_PROTOCOL_PREFIX}${OWNER_KEY}` });
    delete headers[KEY_HEADER];
    expect((await get("/api/private", headers)).statusCode).toBe(401);
  });

  it("lets a state-changing request with the right Origin and cookie through", async () => {
    const res = await app.inject({ method: "POST", url: "/api/private", headers: ownerHeaders() });
    expect(res.statusCode).toBe(200);
  });

  it("checks the Origin before the cookie", async () => {
    const res = await app.inject({ method: "POST", url: "/api/private", headers: pageHeaders() });
    expect(res.statusCode).toBe(403);
  });
});

describe("the gate", () => {
  it("refuses an API route without the cookie with 401, and serves it with the cookie", async () => {
    const without = await get("/api/private", pageHeaders());
    expect(without.statusCode).toBe(401);
    expect(without.json()).toMatchObject({ code: "unauthorized" });
    const withCookie = await get("/api/private", ownerHeaders());
    expect(withCookie.statusCode).toBe(200);
    expect(withCookie.json()).toEqual({ secret: "data" });
  });

  it("needs the key as well as the cookie", async () => {
    const cookieOnly = ownerHeaders();
    delete cookieOnly[KEY_HEADER];
    expect((await get("/api/private", cookieOnly)).statusCode).toBe(401);
    const keyOnly = ownerHeaders();
    delete keyOnly.cookie;
    expect((await get("/api/private", keyOnly)).statusCode).toBe(401);
    expect((await get("/api/private", ownerHeaders({ [KEY_HEADER]: "wrong" }))).statusCode).toBe(401);
    expect((await get("/api/private", ownerHeaders())).statusCode).toBe(200);
  });

  it("refuses a state-changing request with the cookie only", async () => {
    const headers = ownerHeaders();
    delete headers[KEY_HEADER];
    expect((await app.inject({ method: "POST", url: "/api/private", headers })).statusCode).toBe(401);
  });

  it("refuses a wrong, partial and other-port cookie", async () => {
    const cookies = ["oriel_7690=nope", "oriel_7690=", "oriel_7691=anything", "oriel_7690", "other=1"];
    for (const cookie of cookies) {
      expect((await get("/api/private", pageHeaders({ cookie }))).statusCode).toBe(401);
    }
  });

  it("accepts the cookie among others", async () => {
    const owner = ownerHeaders();
    const cookie = `a=1; ${owner.cookie ?? ""}; b=2`;
    expect((await get("/api/private", { ...owner, cookie })).statusCode).toBe(200);
  });

  it("gates an API path spelled with escapes or another case", async () => {
    expect((await get("/%61pi/private", pageHeaders())).statusCode).toBe(401);
    expect((await get("/API/private", pageHeaders())).statusCode).toBe(401);
    expect((await get("/api/private/", pageHeaders())).statusCode).toBe(401);
    expect((await get("/api/%zz", pageHeaders())).statusCode).toBe(400);
  });

  it("gates unknown API paths, so the route list stays private", async () => {
    expect((await get("/api/nothing", pageHeaders())).statusCode).toBe(401);
  });

  it("leaves /api/health, /api/session and the page open without the cookie", async () => {
    expect((await get("/api/health", pageHeaders())).statusCode).toBe(200);
    expect((await get("/api/session", pageHeaders())).json()).toEqual({ signedIn: false });
    expect((await get("/", pageHeaders())).statusCode).toBe(200);
    expect((await get("/index.html", pageHeaders())).statusCode).toBe(200);
    expect((await get("/some/client/route", pageHeaders())).statusCode).toBe(200);
  });

  it("gates DELETE /api/session", async () => {
    const res = await app.inject({
      method: "DELETE",
      url: "/api/session",
      headers: pageHeaders({ origin: TEST_ORIGIN }),
    });
    expect(res.statusCode).toBe(401);
  });
});
