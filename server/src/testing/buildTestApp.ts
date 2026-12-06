import type { FastifyInstance } from "fastify";
import { buildApp, type AppOptions } from "../app.js";
import { RexClient } from "../domain/rex/index.js";

export const TEST_VERSION = "0.0.0-test";
export const TEST_SECRET = "test-secret-test-secret-test-secret-0123";
export const TEST_PORT = 7690;
export const TEST_HOST = `oriel.localhost:${TEST_PORT}`;
export const TEST_ORIGIN = `http://${TEST_HOST}`;

export async function buildTestApp(options: Partial<AppOptions> = {}): Promise<FastifyInstance> {
  return buildApp({
    config: { version: TEST_VERSION, publicPort: TEST_PORT },
    secret: TEST_SECRET,
    webDist: "/nonexistent-web-dist",
    rex: new RexClient({ socketPath: "/nonexistent/rex.sock", version: TEST_VERSION }),
    ...options,
  });
}
