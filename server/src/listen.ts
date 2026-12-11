import { createServer, type AddressInfo, type Server } from "node:net";
import type { FastifyInstance } from "fastify";
import { errorMessage } from "./lib/errors.js";
import { describeAddress, LOOPBACK_HOSTS } from "./lib/loopback.js";

export class ListenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ListenError";
  }
}

export type Bind = (server: Server, host: string, port: number) => Promise<void>;
/** Listens on a socket systemd passed in, by its fd. */
export type Adopt = (server: Server, fd: number) => Promise<void>;

export interface Binders {
  first: (host: string, port: number) => Promise<unknown>;
  extra: Bind;
}

function cannotListen(host: string, port: number, err?: unknown): ListenError {
  const reason = err === undefined ? "" : `: ${errorMessage(err)}`;
  return new ListenError(`Oriel cannot listen on ${describeAddress(host, port)}${reason}`);
}

/** Listens on one more socket and throws a ListenError when it cannot, or must not, serve there. */
type Open = (server: Server) => Promise<void>;

async function serveExtras(app: FastifyInstance, opens: readonly Open[]): Promise<void> {
  const extras: Server[] = [];
  try {
    for (const open of opens) {
      const extra = createServer((socket) => void app.server.emit("connection", socket));
      extras.push(extra);
      await open(extra);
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

function bindExtras(app: FastifyInstance, hosts: readonly string[], port: number, bind: Bind): Promise<void> {
  return serveExtras(
    app,
    hosts.map((host) => async (server) => {
      try {
        await bind(server, host, port);
      } catch (err) {
        throw cannotListen(host, port, err);
      }
      const bound = server.address();
      if (bound === null || typeof bound === "string" || bound.address !== host) throw cannotListen(host, port);
    }),
  );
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

function inheritedError(fd: number, problem: string): ListenError {
  return new ListenError(`Oriel cannot serve the socket systemd passed in as fd ${fd}: ${problem}`);
}

async function openInherited(server: Server, fd: number, port: number, adopt: Adopt): Promise<void> {
  try {
    await adopt(server, fd);
  } catch (err) {
    throw inheritedError(fd, errorMessage(err));
  }
  const bound = server.address();
  if (bound === null || typeof bound === "string") throw inheritedError(fd, "it is not an IP socket");
  if (!LOOPBACK_HOSTS.includes(bound.address) || bound.port !== port) {
    const where = describeAddress(bound.address, bound.port);
    throw inheritedError(fd, `it is ${where}, and Oriel serves only ${LOOPBACK_HOSTS.join(" and ")} on port ${port}`);
  }
}

/**
 * Serves the sockets systemd holds for Oriel. The first goes to Fastify's own server, the others hand their
 * connections to it, so every socket serves the same requests and upgrades. A socket that is not a loopback address
 * on the configured port is closed before anything is served on it, and Oriel refuses to start.
 */
export async function listenOnInherited(
  app: FastifyInstance,
  fds: readonly [number, ...number[]],
  port: number,
  adopt: Adopt,
): Promise<void> {
  const [first, ...others] = fds;
  await app.ready();
  try {
    await openInherited(app.server, first, port, adopt);
  } catch (err) {
    app.server.close();
    await app.close();
    throw err;
  }
  await serveExtras(
    app,
    others.map((fd) => (server) => openInherited(server, fd, port, adopt)),
  );
}
