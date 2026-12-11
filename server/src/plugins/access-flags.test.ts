import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pageHeaders } from "../testing/access.js";
import { buildTestApp, TEST_ORIGIN, TEST_PORT } from "../testing/buildTestApp.js";

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildTestApp();
  app.get("/api/open", { config: { access: "open" } }, async () => ({ open: true }));
  app.post("/api/open", { config: { access: "open" } }, async () => ({ posted: true }));
  app.get("/api/closed", async () => ({ secret: "data" }));
  app.get("/api/misspelt", { config: { acess: "open" } }, async () => ({ secret: "data" }));
  app.get("/api/probe", { config: { access: "open", probe: true } }, async () => ({ probed: true }));
  app.post("/api/probe", { config: { access: "open", probe: true } }, async () => ({ posted: true }));
  app.get("/api/probe-only", { config: { probe: true } }, async () => ({ secret: "data" }));
});

afterEach(async () => {
  await app.close();
});

const send = (method: "GET" | "HEAD" | "POST", url: string, headers: Record<string, string>) =>
  app.inject({ method, url, headers });

describe("a route marked open", () => {
  it("answers its GET and the automatic HEAD signed out", async () => {
    const res = await send("GET", "/api/open", pageHeaders());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ open: true });
    expect((await send("HEAD", "/api/open", pageHeaders())).statusCode).toBe(200);
  });

  it("answers a POST signed out with Oriel's Origin, and still refuses one without it with 403", async () => {
    const res = await send("POST", "/api/open", pageHeaders({ origin: TEST_ORIGIN }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ posted: true });
    expect((await send("POST", "/api/open", pageHeaders())).statusCode).toBe(403);
  });

  it("leaves a route without the flag, or with a misspelt one, gated", async () => {
    expect((await send("GET", "/api/closed", pageHeaders())).statusCode).toBe(401);
    expect((await send("HEAD", "/api/closed", pageHeaders())).statusCode).toBe(401);
    expect((await send("GET", "/api/misspelt", pageHeaders())).statusCode).toBe(401);
  });

  it("does not open an unknown API path, by GET or HEAD", async () => {
    expect((await send("GET", "/api/nothing", pageHeaders())).statusCode).toBe(401);
    expect((await send("HEAD", "/api/nothing", pageHeaders())).statusCode).toBe(401);
  });

  it("does not open another case or an escaped spelling of an open path", async () => {
    for (const url of ["/API/session", "/%41PI/session", "/API/open", "/%41PI/open", "/Api/health"]) {
      const res = await send("GET", url, pageHeaders());
      expect({ url, status: res.statusCode }).toEqual({ url, status: 401 });
    }
  });
});

describe("the probe flag on a loopback name", () => {
  it.each(["127.0.0.1", "[::1]", "localhost"])("answers GET and HEAD of an open probe route on %s", async (name) => {
    const host = `${name}:${TEST_PORT}`;
    const res = await send("GET", "/api/probe", { host });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ probed: true });
    expect((await send("HEAD", "/api/probe", { host })).statusCode).toBe(200);
  });

  it("refuses an open route without the probe flag with 421", async () => {
    expect((await send("GET", "/api/open", { host: `127.0.0.1:${TEST_PORT}` })).statusCode).toBe(421);
  });

  it("refuses a probe POST with 421, even with Oriel's Origin", async () => {
    const headers = { host: `127.0.0.1:${TEST_PORT}`, origin: TEST_ORIGIN };
    expect((await send("POST", "/api/probe", headers)).statusCode).toBe(421);
  });

  it("does nothing for a route that is not also marked open", async () => {
    expect((await send("GET", "/api/probe-only", { host: `127.0.0.1:${TEST_PORT}` })).statusCode).toBe(421);
    expect((await send("GET", "/api/probe-only", pageHeaders())).statusCode).toBe(401);
  });
});
