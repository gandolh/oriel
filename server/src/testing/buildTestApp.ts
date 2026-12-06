import type { FastifyInstance } from "fastify";
import { buildApp, type AppOptions } from "../app.js";
import { RexClient } from "../domain/rex/index.js";

export const TEST_VERSION = "0.0.0-test";

export async function buildTestApp(options: Partial<AppOptions> = {}): Promise<FastifyInstance> {
  return buildApp({
    config: { version: TEST_VERSION },
    webDist: "/nonexistent-web-dist",
    rex: new RexClient({ socketPath: "/nonexistent/rex.sock", version: TEST_VERSION }),
    ...options,
  });
}
