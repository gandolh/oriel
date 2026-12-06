import { existsSync } from "node:fs";
import fastifyStatic from "@fastify/static";
import fp from "fastify-plugin";
import type { ErrorBody } from "@oriel/shared";
import { decodedPath, isApiPath } from "../lib/request-path.js";

export interface PageOptions {
  webDist: string;
}

export const pagePlugin = fp<PageOptions>(
  async (app, { webDist }) => {
    const serving = existsSync(webDist);
    if (serving) await app.register(fastifyStatic, { root: webDist });
    app.setNotFoundHandler((request, reply) => {
      const path = request.url.split("?")[0] ?? "/";
      const isApi = isApiPath(decodedPath(request.url));
      if (serving && !isApi && (request.method === "GET" || request.method === "HEAD")) {
        return reply.sendFile("index.html");
      }
      const body: ErrorBody = { code: "not_found", message: `no route ${request.method} ${path}` };
      return reply.status(404).send(body);
    });
  },
  { name: "page" },
);
