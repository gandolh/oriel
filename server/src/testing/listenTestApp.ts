import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { RexClient } from "../domain/rex/index.js";
import { createCredentials } from "../lib/credentials.js";
import { loadSecret } from "../lib/secret.js";
import { TEST_PORT, TEST_VERSION } from "./buildTestApp.js";

export interface ListeningApp {
  app: FastifyInstance;
  port: number;
  cookie: string;
  close(): Promise<void>;
}

export async function listenTestApp(addRoutes?: (app: FastifyInstance) => void): Promise<ListeningApp> {
  const folder = mkdtempSync(join(tmpdir(), "oriel-listen-"));
  const secret = loadSecret(join(folder, "secret"));
  const app = await buildApp({
    config: { version: TEST_VERSION, publicPort: TEST_PORT },
    secret,
    webDist: join(folder, "no-web-dist"),
    rex: new RexClient({ socketPath: join(folder, "rex.sock"), version: TEST_VERSION }),
  });
  addRoutes?.(app);
  await app.listen({ host: "127.0.0.1", port: 0 });
  const { port } = app.server.address() as AddressInfo;
  return {
    app,
    port,
    cookie: createCredentials(secret, TEST_PORT).signInCookie().split(";")[0] ?? "",
    async close() {
      await app.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
