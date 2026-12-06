import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pageHeaders } from "../testing/access.js";
import { buildTestApp } from "../testing/buildTestApp.js";
import { contentSecurityPolicy, inlineScriptHashes } from "./security-headers.js";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const BOOT = '(function () { document.documentElement.dataset.theme = "light"; })();';
const PAGE = `<!doctype html><html><head><script>${BOOT}</script><script type="module" src="/assets/a.js"></script></head><body></body></html>`;

describe("the security headers", () => {
  it("hashes the inline script of the built page, and no other", () => {
    const hash = `'sha256-${createHash("sha256").update(BOOT).digest("base64")}'`;
    expect(inlineScriptHashes(PAGE)).toEqual([hash]);
  });

  it("sets all three on every kind of reply", async () => {
    const webDist = mkdtempSync(join(tmpdir(), "oriel-headers-"));
    folders.push(webDist);
    writeFileSync(join(webDist, "index.html"), PAGE);
    const app = await buildTestApp({ webDist });
    try {
      const hash = inlineScriptHashes(PAGE);
      const policy = contentSecurityPolicy(hash);
      const replies = [
        await app.inject({ method: "GET", url: "/", headers: pageHeaders() }),
        await app.inject({ method: "GET", url: "/api/health", headers: pageHeaders() }),
        await app.inject({ method: "GET", url: "/api/nothing", headers: pageHeaders() }),
        await app.inject({ method: "GET", url: "/", headers: { host: "evil.example" } }),
        await app.inject({ method: "GET", url: "/x", headers: { host: "127.0.0.1:7690" } }),
      ];
      expect(replies.map((reply) => reply.statusCode)).toEqual([200, 200, 401, 421, 308]);
      for (const reply of replies) {
        expect(reply.headers["referrer-policy"]).toBe("no-referrer");
        expect(reply.headers["x-content-type-options"]).toBe("nosniff");
        expect(reply.headers["content-security-policy"]).toBe(policy);
      }
      expect(policy).toBe(
        `default-src 'self'; script-src 'self' ${hash.join(" ")}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
      );
      expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/);
    } finally {
      await app.close();
    }
  });
});
