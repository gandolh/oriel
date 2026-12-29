import { STATUS_CODES } from "node:http";
import type { Socket } from "node:net";
import { serializerCompiler, validatorCompiler } from "@fastify/type-provider-zod";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { EVENTS_PROTOCOL, VIEWER_MAX_MESSAGE_BYTES, VIEWER_PROTOCOL, type ErrorBody } from "@oriel/shared";
import type { Config } from "./config.js";
import type { StreamsManager } from "./domain/mirror/index.js";
import type { RexClient, RexLogger, SessionModel } from "./domain/rex/index.js";
import type { StatusModel } from "./domain/status/index.js";
import { EventsHub, eventsRoutes, type EventsLimits } from "./features/events/index.js";
import { healthRoutes } from "./features/health/index.js";
import { sessionRoutes } from "./features/session/index.js";
import { sessionsRoutes } from "./features/sessions/index.js";
import { ViewerHubs, viewerRoutes, type ViewerLimits } from "./features/viewers/index.js";
import { createCredentials } from "./lib/credentials.js";
import { UNREADABLE_PATH } from "./lib/request-path.js";
import { accessPlugin } from "./plugins/access.js";
import { errorsPlugin } from "./plugins/errors.js";
import { pagePlugin } from "./plugins/page.js";
import { securityHeadersFor, securityHeadersPlugin } from "./plugins/security-headers.js";

const CLIENT_ERRORS: Record<string, { status: number; message: string }> = {
  ERR_HTTP_REQUEST_TIMEOUT: { status: 408, message: "The request took too long to arrive" },
  HPE_HEADER_OVERFLOW: { status: 431, message: "The request headers are too large" },
};
const UNREADABLE_REQUEST = { status: 400, message: "Oriel could not read the request" };
const WEBSOCKET_CLOSE_TIMEOUT_MS = 1_500;

function errorReply(securityHeaders: Record<string, string>, message: string) {
  const body: ErrorBody = { code: "bad_request", message };
  const text = JSON.stringify(body);
  const head: Record<string, string | number> = {
    ...securityHeaders,
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
  };
  return { head, text };
}

function clientErrorHandler(securityHeaders: Record<string, string>) {
  return (error: NodeJS.ErrnoException, socket: Socket): void => {
    if (error.code === "ECONNRESET" || socket.destroyed) return;
    const { status, message } = CLIENT_ERRORS[error.code ?? ""] ?? UNREADABLE_REQUEST;
    if (socket.writable) {
      const { head, text } = errorReply(securityHeaders, message);
      const headers = Object.entries({ ...head, connection: "close" });
      const lines = [`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ""}`, ...headers.map(([k, v]) => `${k}: ${v}`)];
      socket.write(`${lines.join("\r\n")}\r\n\r\n${text}`);
    }
    socket.destroy(error);
  };
}

export interface AppOptions {
  config: Pick<Config, "version" | "publicPort" | "foldersFile">;
  secret: string;
  webDist: string;
  rex: RexClient;
  sessions: Pick<SessionModel, "sessions" | "attach">;
  streams: Pick<StreamsManager, "acquire" | "close">;
  status: Pick<
    StatusModel,
    "list" | "get" | "windows" | "seen" | "onListChanged" | "onSessionChanged" | "onWindowsChanged" | "close"
  >;
  viewerLimits?: Partial<ViewerLimits>;
  eventsLimits?: Partial<EventsLimits>;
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
      const { head, text } = errorReply(securityHeaders, UNREADABLE_PATH);
      reply.raw.writeHead(400, head);
      reply.raw.end(text);
    },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const credentials = createCredentials(options.secret, options.config.publicPort);
  const log: RexLogger = {
    debug: (message) => app.log.debug(message),
    info: (message) => app.log.info(message),
    warn: (message) => app.log.warn(message),
    error: (message) => app.log.error(message),
  };
  const hubs = new ViewerHubs({
    streams: options.streams,
    rex: options.rex,
    logger: log,
    limits: options.viewerLimits,
  });
  const events = new EventsHub({ status: options.status, rex: options.rex, limits: options.eventsLimits });

  const websocketOptions = {
    maxPayload: VIEWER_MAX_MESSAGE_BYTES,
    perMessageDeflate: false,
    closeTimeout: WEBSOCKET_CLOSE_TIMEOUT_MS,
    handleProtocols: (protocols: Set<string>) =>
      [VIEWER_PROTOCOL, EVENTS_PROTOCOL].find((protocol) => protocols.has(protocol)) ?? false,
  };
  await app.register(fastifyWebsocket, {
    options: websocketOptions,
    preClose: (done) => {
      hubs.close();
      events.close();
      app.websocketServer.close(() => done());
    },
  });
  await app.register(errorsPlugin);
  await app.register(securityHeadersPlugin, { headers: securityHeaders });
  await app.register(accessPlugin, { publicPort: options.config.publicPort, credentials });
  await app.register(pagePlugin, { webDist: options.webDist });

  app.addHook("onClose", async () => {
    options.status.close();
    options.streams.close();
    options.rex.close();
  });

  await app.register(sessionRoutes, { credentials });
  await app.register(healthRoutes, {
    version: options.config.version,
    rexStatus: () => options.rex.getStatus(),
    credentials,
  });
  await app.register(sessionsRoutes, {
    rex: options.rex,
    sessions: options.sessions,
    status: options.status,
    foldersFile: options.config.foldersFile,
    logger: log,
  });
  await app.register(viewerRoutes, { hubs });
  await app.register(eventsRoutes, { hub: events });

  return app;
}
