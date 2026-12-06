import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEST_HOST, TEST_ORIGIN, TEST_PORT } from "../testing/buildTestApp.js";
import { listenTestApp, type ListeningApp } from "../testing/listenTestApp.js";
import { rawRequest } from "../testing/rawRequest.js";

let oriel: ListeningApp;

beforeAll(async () => {
  oriel = await listenTestApp((app) => {
    app.get("/api/private", async () => ({ secret: "data" }));
    app.post("/api/private", async () => ({ changed: true }));
    app.delete("/api/private", async () => ({ deleted: true }));
  });
});

afterAll(async () => {
  await oriel.close();
});

const UPGRADE = {
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
};

type Kind = "GET" | "POST" | "DELETE" | "UPGRADE";

function send(kind: Kind, target: string, extra: Record<string, string> = {}) {
  const method = kind === "UPGRADE" ? "GET" : kind;
  const headers = { host: TEST_HOST, origin: TEST_ORIGIN, ...(kind === "UPGRADE" ? UPGRADE : {}), ...extra };
  return rawRequest(oriel.port, `${method} ${target} HTTP/1.1`, headers);
}

const escaped = (path: string) => `${path.replace("/api/", "/%61pi/")}#%`;

const gated: [Kind, string][] = [
  ["GET", "/api/private"],
  ["POST", "/api/private"],
  ["DELETE", "/api/private"],
  ["UPGRADE", "/api/private"],
  ["DELETE", "/api/session"],
  ["GET", "/api/nothing"],
  ["POST", "/api/nothing"],
  ["DELETE", "/api/nothing"],
  ["UPGRADE", "/api/nothing"],
];

describe("the request target, over a real socket", () => {
  it.each(gated)("refuses %s %s in absolute form with http:// or https:// with 400", async (kind, path) => {
    for (const target of [`http://${TEST_HOST}${path}`, `https://x${path}`]) {
      const res = await send(kind, target);
      expect({ target, status: res.status }).toEqual({ target, status: 400 });
      expect(JSON.parse(res.body)).toMatchObject({ code: "bad_request" });
    }
  });

  it.each(gated)("refuses %s %s spelled /%61pi and cut by # without the cookie with 401", async (kind, path) => {
    const res = await send(kind, escaped(path));
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body)).toMatchObject({ code: "unauthorized" });
  });

  it("refuses absolute form on the open routes too", async () => {
    expect((await send("GET", `http://${TEST_HOST}/api/session`)).status).toBe(400);
    expect((await send("GET", `https://x/api/health`)).status).toBe(400);
  });

  it("refuses a path that cannot be decoded with 400", async () => {
    expect((await send("GET", "/api/private%zz")).status).toBe(400);
    expect((await send("GET", "/page%zz")).status).toBe(400);
  });

  it("answers an undecodable target with the error body and the security headers", async () => {
    for (const target of ["/api/private%zz", "/page%zz"]) {
      const res = await send("GET", target);
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body)).toMatchObject({ code: "bad_request" });
      expect(res.headers["referrer-policy"]).toBe("no-referrer");
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
      expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
    }
  });

  it("answers an undecodable target with a fixed message that does not repeat the path", async () => {
    const target = "/<script>alert(1)</script>%zz";
    const res = await rawRequest(oriel.port, `GET ${target} HTTP/1.1`, { host: "evil.example" });
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ code: "bad_request", message: "The request path cannot be decoded" });
    expect(res.body).not.toContain("script");
  });

  it("answers a request with no Host with 421, the error body and the security headers", async () => {
    const res = await rawRequest(oriel.port, "GET / HTTP/1.1", {});
    expect(res.status).toBe(421);
    expect(JSON.parse(res.body)).toMatchObject({ code: "misdirected" });
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
  });

  it("answers a request the HTTP parser refuses with 400, the error body and the security headers", async () => {
    const res = await rawRequest(oriel.port, "GET \\x HTTP/1.1", { host: TEST_HOST });
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ code: "bad_request", message: "Oriel could not read the request" });
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
  });

  it("still serves the page for a client route and for a path that only starts like the API", async () => {
    const signedIn = { cookie: oriel.cookie, "x-oriel-key": oriel.key };
    expect((await send("GET", "/some/route", signedIn)).status).toBe(200);
    expect((await send("GET", "/apple", signedIn)).status).toBe(200);
  });

  it("answers an unknown API path spelled with escapes with a 404 body for a signed-in browser", async () => {
    const signedIn = { cookie: oriel.cookie, "x-oriel-key": oriel.key };
    for (const target of ["/%61pi/nothing", "/api/nothing", "/%41PI/nothing"]) {
      const res = await send("GET", target, signedIn);
      expect({ target, status: res.status }).toEqual({ target, status: 404 });
      expect(JSON.parse(res.body)).toMatchObject({ code: "not_found" });
    }
  });

  it("serves the same targets with the cookie, so the refusals above are the gate's", async () => {
    const cookie = { cookie: oriel.cookie, "x-oriel-key": oriel.key };
    const plain = await send("GET", "/api/private", cookie);
    expect(plain.status).toBe(200);
    expect(JSON.parse(plain.body)).toEqual({ secret: "data" });
    expect((await send("GET", escaped("/api/private"), cookie)).status).toBe(200);
    expect((await send("UPGRADE", escaped("/api/private"), cookie)).status).toBe(200);
    expect((await send("DELETE", escaped("/api/session"), cookie)).status).toBe(204);
  });

  it.each(["127.0.0.1", "localhost", "[::1]"])(
    "sends a page load on %s to oriel.localhost and answers health there",
    async (name) => {
      const host = `${name}:${TEST_PORT}`;
      const page = await rawRequest(oriel.port, "GET /some/page?x=1 HTTP/1.1", { host });
      expect(page.status).toBe(308);
      expect(page.headers.location).toBe(`${TEST_ORIGIN}/some/page?x=1`);
      const health = await rawRequest(oriel.port, "GET /api/health HTTP/1.1", { host });
      expect(health.status).toBe(200);
      expect((await rawRequest(oriel.port, "GET /api/private HTTP/1.1", { host })).status).toBe(421);
    },
  );

  it("keeps the open routes open under any spelling of their path", async () => {
    const session = await send("GET", escaped("/api/session"));
    expect(session.status).toBe(200);
    expect(JSON.parse(session.body)).toEqual({ signedIn: false });
    expect((await send("GET", "/api/health?x=1#y")).status).toBe(200);
  });
});
