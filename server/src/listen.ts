import { createServer, type Server } from "node:net";
import type { FastifyInstance } from "fastify";

export class ListenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ListenError";
  }
}

export type Bind = (server: Server, host: string, port: number) => Promise<void>;

export function describeAddress(host: string, port: number): string {
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}

export async function bindExtras(
  app: FastifyInstance,
  hosts: readonly string[],
  port: number,
  bind: Bind,
): Promise<void> {
  const extras: Server[] = [];
  try {
    for (const host of hosts) {
      const extra = createServer((socket) => void app.server.emit("connection", socket));
      extras.push(extra);
      try {
        await bind(extra, host, port);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new ListenError(`Oriel cannot listen on ${describeAddress(host, port)}: ${reason}`);
      }
      const bound = extra.address();
      if (bound === null || typeof bound === "string" || bound.address !== host) {
        throw new ListenError(`Oriel cannot listen on ${describeAddress(host, port)}`);
      }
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
