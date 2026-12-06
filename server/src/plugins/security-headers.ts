import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fp from "fastify-plugin";

export interface SecurityHeadersOptions {
  webDist: string;
}

const INLINE_SCRIPT = /<script(?![^>]*\ssrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi;

export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(INLINE_SCRIPT)]
    .map((match) => match[1] ?? "")
    .filter((body) => body.trim() !== "")
    .map((body) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`);
}

export function contentSecurityPolicy(scriptHashes: readonly string[]): string {
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scriptHashes].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
}

export function securityHeadersFor(webDist: string): Record<string, string> {
  const indexPath = join(webDist, "index.html");
  const hashes = existsSync(indexPath) ? inlineScriptHashes(readFileSync(indexPath, "utf8")) : [];
  return {
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": contentSecurityPolicy(hashes),
  };
}

export const securityHeadersPlugin = fp<SecurityHeadersOptions>(
  async (app, { webDist }) => {
    const headers = securityHeadersFor(webDist);
    app.addHook("onSend", async (_request, reply) => {
      reply.headers(headers);
    });
  },
  { name: "security-headers" },
);
