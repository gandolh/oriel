import { createServer, type Server } from "node:net";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { bindExtras, ListenError, type Bind } from "./listen.js";

const bind: Bind = (server, host, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host, port, exclusive: true }, () => {
      resolve();
    });
  });

async function listenOn(app: ReturnType<typeof Fastify>, hosts: string[], port: number): Promise<number> {
  const [first = "", ...others] = hosts;
  await app.listen({ host: first, port });
  const bound = (app.server.address() as { port: number }).port;
  await bindExtras(app, others, bound, bind);
  return bound;
}

const held: Server[] = [];
afterEach(async () => {
  for (const server of held.splice(0)) await new Promise((resolve) => server.close(resolve));
});

function hold(host: string, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    held.push(server);
    server.once("error", reject);
    server.listen({ host, port }, () => {
      resolve((server.address() as { port: number }).port);
    });
  });
}

async function get(host: string, port: number): Promise<number> {
  const target = host.includes(":") ? `[${host}]` : host;
  const res = await fetch(`http://${target}:${port}/`);
  return res.status;
}

describe("listenOn", () => {
  it("answers on 127.0.0.1 and ::1 at the same port", async () => {
    const app = Fastify();
    app.get("/", async () => ({ ok: true }));
    const port = await listenOn(app, ["127.0.0.1", "::1"], 7696);
    try {
      expect(await get("127.0.0.1", port)).toBe(200);
      expect(await get("::1", port)).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("frees both addresses on close", async () => {
    const app = Fastify();
    const port = await listenOn(app, ["127.0.0.1", "::1"], 7696);
    await app.close();
    await expect(hold("127.0.0.1", port)).resolves.toBe(port);
    await expect(hold("::1", port)).resolves.toBe(port);
  });

  it("refuses to start when [::1] is taken, naming the port and the address", async () => {
    const port = await hold("::1", 7697);
    const app = Fastify();
    const failure = await listenOn(app, ["127.0.0.1", "::1"], port).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(ListenError);
    expect((failure as Error).message).toContain(`[::1]:${port}`);
    await expect(hold("127.0.0.1", port)).resolves.toBe(port);
  });

  it("keeps a single binding for a single host", async () => {
    const app = Fastify();
    const port = await listenOn(app, ["127.0.0.1"], 7699);
    try {
      await expect(hold("::1", port)).resolves.toBe(port);
    } finally {
      await app.close();
    }
  });
});
