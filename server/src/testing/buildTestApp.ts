import type { FastifyInstance } from "fastify";
import { buildApp, type AppOptions } from "../app.js";
import { StreamsManager } from "../domain/mirror/index.js";
import { RexClient, SessionModel } from "../domain/rex/index.js";
import { StatusModel } from "../domain/status/index.js";
import { testGhostty } from "./ghostty.js";

export const TEST_VERSION = "0.0.0-test";
export const TEST_SECRET = "test-secret-test-secret-test-secret-0123";
export const TEST_PORT = 7690;
/** The settings an app in a test is built with. Its list of folders is a file that isn't there. */
export const TEST_CONFIG: AppOptions["config"] = {
  version: TEST_VERSION,
  publicPort: TEST_PORT,
  foldersFile: "/nonexistent/folders",
};
export const TEST_HOST = `oriel.localhost:${TEST_PORT}`;
export const TEST_ORIGIN = `http://${TEST_HOST}`;

export function idleRexParts(
  rex: RexClient,
  socketPath: string,
): { sessions: SessionModel; streams: StreamsManager; status: StatusModel } {
  const sessions = new SessionModel(rex);
  return {
    sessions,
    streams: new StreamsManager({ client: rex, ghostty: testGhostty(), sessions, socketPath }),
    status: new StatusModel(rex, sessions),
  };
}

/** A status model that knows no sessions, for tests that build the app around a stand-in session model. */
export function noStatus(): AppOptions["status"] {
  return {
    list: () => [],
    get: () => undefined,
    windows: () => [],
    seen: () => undefined,
    onListChanged: () => () => undefined,
    onSessionChanged: () => () => undefined,
    onWindowsChanged: () => () => undefined,
    close: () => undefined,
  };
}

export async function buildTestApp(options: Partial<AppOptions> = {}): Promise<FastifyInstance> {
  const socketPath = "/nonexistent/rex.sock";
  const rex = options.rex ?? new RexClient({ socketPath, version: TEST_VERSION });
  return buildApp({
    config: TEST_CONFIG,
    secret: TEST_SECRET,
    webDist: "/nonexistent-web-dist",
    rex,
    ...idleRexParts(rex, socketPath),
    ...options,
  });
}
