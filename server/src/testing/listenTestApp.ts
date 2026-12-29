import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { RexClient } from "../domain/rex/index.js";
import { listenOnHosts, type Bind, type Binders } from "../listen.js";
import { idleRexParts, TEST_CONFIG, TEST_PORT, TEST_SECRET, TEST_VERSION } from "./buildTestApp.js";

export interface ListeningApp {
  port: number;
  secretFile: string;
  close(): Promise<void>;
}

export interface ListenOptions {
  port?: number;
  hosts?: readonly [string, ...string[]];
}

const bind: Bind = (server, host, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host, port, exclusive: true }, () => {
      resolve();
    });
  });

export function testBinders(app: FastifyInstance): Binders {
  return { first: (host, port) => app.listen({ host, port }), extra: bind };
}

function hold(host: string, port: number): Promise<Server | null> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(null));
    probe.listen({ host, port, exclusive: true }, () => resolve(probe));
  });
}

function release(server: Server | null): Promise<void> {
  return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
}

export async function freePort(): Promise<number> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const v6 = await hold("::1", 0);
    if (v6 === null) break;
    const { port } = v6.address() as AddressInfo;
    const v4 = await hold("127.0.0.1", port);
    await release(v6);
    await release(v4);
    if (v4 !== null) return port;
  }
  throw new Error("no port is free on both 127.0.0.1 and ::1");
}

export async function listenTestApp(
  addRoutes?: (app: FastifyInstance) => void,
  options: ListenOptions = {},
): Promise<ListeningApp> {
  const folder = mkdtempSync(join(tmpdir(), "oriel-listen-"));
  const secretFile = join(folder, "secret");
  writeFileSync(secretFile, TEST_SECRET, { mode: 0o600 });
  const webDist = join(folder, "web-dist");
  mkdirSync(webDist);
  writeFileSync(join(webDist, "index.html"), "<!doctype html><title>Oriel</title>");
  const socketPath = join(folder, "rex.sock");
  const rex = new RexClient({ socketPath, version: TEST_VERSION });
  const app = await buildApp({
    config: { ...TEST_CONFIG, publicPort: options.port ?? TEST_PORT },
    secret: TEST_SECRET,
    webDist,
    rex,
    ...idleRexParts(rex, socketPath),
  });
  addRoutes?.(app);
  const port = await listenOnHosts(app, options.hosts ?? ["127.0.0.1"], options.port ?? 0, testBinders(app));
  return {
    port,
    secretFile,
    async close() {
      await app.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
