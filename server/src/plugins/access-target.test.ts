import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEST_HOST, TEST_ORIGIN } from "../testing/buildTestApp.js";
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

  it("serves the same targets with the cookie, so the refusals above are the gate's", async () => {
    const cookie = { cookie: oriel.cookie };
    const plain = await send("GET", "/api/private", cookie);
    expect(plain.status).toBe(200);
    expect(JSON.parse(plain.body)).toEqual({ secret: "data" });
    expect((await send("GET", escaped("/api/private"), cookie)).status).toBe(200);
    expect((await send("UPGRADE", escaped("/api/private"), cookie)).status).toBe(200);
    expect((await send("DELETE", escaped("/api/session"), cookie)).status).toBe(204);
  });

  it("keeps the open routes open under any spelling of their path", async () => {
    const session = await send("GET", escaped("/api/session"));
    expect(session.status).toBe(200);
    expect(JSON.parse(session.body)).toEqual({ signedIn: false });
    expect((await send("GET", "/api/health?x=1#y")).status).toBe(200);
  });
});
