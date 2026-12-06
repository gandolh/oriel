import { STATUS_CODES } from "node:http";
import type { Socket } from "node:net";
import { serializerCompiler, validatorCompiler } from "@fastify/type-provider-zod";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { ErrorBody } from "@oriel/shared";
import type { Config } from "./config.js";
import type { StreamsManager } from "./domain/mirror/index.js";
import type { RexClient } from "./domain/rex/index.js";
import { healthRoutes } from "./features/health/index.js";
import { sessionRoutes } from "./features/session/index.js";
import { createCredentials } from "./lib/credentials.js";
import { accessPlugin } from "./plugins/access.js";
import { errorsPlugin } from "./plugins/errors.js";
import { pagePlugin } from "./plugins/page.js";
import { securityHeadersFor, securityHeadersPlugin } from "./plugins/security-headers.js";

const UNREADABLE_PATH = "The request path cannot be decoded";
const CLIENT_ERRORS: Record<string, { status: number; message: string }> = {
  ERR_HTTP_REQUEST_TIMEOUT: { status: 408, message: "The request took too long to arrive" },
  HPE_HEADER_OVERFLOW: { status: 431, message: "The request headers are too large" },
};
const UNREADABLE_REQUEST = { status: 400, message: "Oriel could not read the request" };

function errorHead(securityHeaders: Record<string, string>, text: string): Record<string, string | number> {
  return {
    ...securityHeaders,
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
  };
}

function clientErrorHandler(securityHeaders: Record<string, string>) {
  return (error: NodeJS.ErrnoException, socket: Socket): void => {
    if (error.code === "ECONNRESET" || socket.destroyed) return;
    const { status, message } = CLIENT_ERRORS[error.code ?? ""] ?? UNREADABLE_REQUEST;
    if (socket.writable) {
      const body: ErrorBody = { code: "bad_request", message };
      const text = JSON.stringify(body);
      const headers = Object.entries({ ...errorHead(securityHeaders, text), connection: "close" });
      const head = [`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ""}`, ...headers.map(([k, v]) => `${k}: ${v}`)];
      socket.write(`${head.join("\r\n")}\r\n\r\n${text}`);
    }
    socket.destroy(error);
  };
}

export interface AppOptions {
  config: Pick<Config, "version" | "publicPort">;
  secret: string;
  webDist: string;
  rex: RexClient;
  streams?: Pick<StreamsManager, "close">;
  logger?: FastifyServerOptions["logger"];
  server?: Pick<FastifyServerOptions, "connectionTimeout" | "requestTimeout" | "keepAliveTimeout">;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const securityHeaders = securityHeadersFor(options.webDist);
  const app = Fastify({
    ...options.server,
    logger: options.logger ?? false,
    http: { requireHostHeader: false },
    clientErrorHandler: clientErrorHandler(securityHeaders),
    frameworkErrors: (_error, _request, reply) => {
      const body: ErrorBody = { code: "bad_request", message: UNREADABLE_PATH };
      const text = JSON.stringify(body);
      reply.raw.writeHead(400, errorHead(securityHeaders, text));
      reply.raw.end(text);
    },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const credentials = createCredentials(options.secret, options.config.publicPort);

  await app.register(errorsPlugin);
  await app.register(securityHeadersPlugin, { webDist: options.webDist });
  await app.register(accessPlugin, { publicPort: options.config.publicPort, credentials });
  await app.register(pagePlugin, { webDist: options.webDist });

  app.addHook("onClose", async () => {
    options.streams?.close();
    options.rex.close();
  });

  await app.register(sessionRoutes, { credentials });
  await app.register(healthRoutes, {
    version: options.config.version,
    rexStatus: () => options.rex.getStatus(),
    credentials,
  });

  return app;
}
