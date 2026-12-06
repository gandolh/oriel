import { createServer, type AddressInfo, type Server } from "node:net";
import type { FastifyInstance } from "fastify";
import { errorMessage } from "./lib/errors.js";

export class ListenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ListenError";
  }
}

export type Bind = (server: Server, host: string, port: number) => Promise<void>;

export interface Binders {
  first: (host: string, port: number) => Promise<unknown>;
  extra: Bind;
}

function describeAddress(host: string, port: number): string {
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}

function cannotListen(host: string, port: number, err?: unknown): ListenError {
  const reason = err === undefined ? "" : `: ${errorMessage(err)}`;
  return new ListenError(`Oriel cannot listen on ${describeAddress(host, port)}${reason}`);
}

async function bindExtras(app: FastifyInstance, hosts: readonly string[], port: number, bind: Bind): Promise<void> {
  const extras: Server[] = [];
  try {
    for (const host of hosts) {
      const extra = createServer((socket) => void app.server.emit("connection", socket));
      extras.push(extra);
      try {
        await bind(extra, host, port);
      } catch (err) {
        throw cannotListen(host, port, err);
      }
      const bound = extra.address();
      if (bound === null || typeof bound === "string" || bound.address !== host) throw cannotListen(host, port);
    }
  } catch (err) {
    for (const extra of extras) extra.close();
    await app.close();
    throw err;
  }
  app.server.once("close", () => {
    for (const extra of extras) extra.close();
  });
}

export async function listenOnHosts(
  app: FastifyInstance,
  hosts: readonly [string, ...string[]],
  port: number,
  binders: Binders,
): Promise<number> {
  const [first, ...others] = hosts;
  try {
    await binders.first(first, port);
  } catch (err) {
    throw cannotListen(first, port, err);
  }
  const bound = (app.server.address() as AddressInfo).port;
  await bindExtras(app, others, bound, binders.extra);
  return bound;
}
