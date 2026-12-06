import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { RexClient } from "../domain/rex/index.js";
import { createCredentials } from "../lib/credentials.js";
import { loadSecret } from "../lib/secret.js";
import { bindExtras, type Bind } from "../listen.js";
import { TEST_PORT, TEST_VERSION } from "./buildTestApp.js";

export interface ListeningApp {
  app: FastifyInstance;
  port: number;
  cookie: string;
  key: string;
  secretFile: string;
  close(): Promise<void>;
}

export interface ListenOptions {
  port?: number;
  hosts?: string[];
}

const bind: Bind = (server, host, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host, port, exclusive: true }, () => {
      resolve();
    });
  });

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen({ host: "::1", port: 0, exclusive: true }, () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

export async function listenTestApp(
  addRoutes?: (app: FastifyInstance) => void,
  options: ListenOptions = {},
): Promise<ListeningApp> {
  const folder = mkdtempSync(join(tmpdir(), "oriel-listen-"));
  const secretFile = join(folder, "secret");
  const secret = loadSecret(secretFile);
  const webDist = join(folder, "web-dist");
  mkdirSync(webDist);
  writeFileSync(join(webDist, "index.html"), "<!doctype html><title>Oriel</title>");
  const publicPort = options.port ?? TEST_PORT;
  const app = await buildApp({
    config: { version: TEST_VERSION, publicPort },
    secret,
    webDist,
    rex: new RexClient({ socketPath: join(folder, "rex.sock"), version: TEST_VERSION }),
  });
  addRoutes?.(app);
  const [first = "127.0.0.1", ...others] = options.hosts ?? ["127.0.0.1"];
  await app.listen({ host: first, port: options.port ?? 0 });
  const { port } = app.server.address() as AddressInfo;
  await bindExtras(app, others, port, bind);
  const credentials = createCredentials(secret, publicPort);
  return {
    app,
    port,
    cookie: credentials.signInCookie().split(";")[0] ?? "",
    key: credentials.key,
    secretFile,
    async close() {
      await app.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
