import closeWithGrace from "close-with-grace";
import { buildApp } from "./app.js";
import { StreamsManager } from "./domain/mirror/index.js";
import { RexClient, SessionModel, type RexLogger } from "./domain/rex/index.js";
import { ConfigError, loadConfig, webDistPath, type Config } from "./config.js";

let config: Config;
try {
  config = loadConfig();
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error(`Oriel cannot start:\n${err.message}`);
  process.exit(1);
}

const CONNECTION_TIMEOUT_MS = 45_000;
const REQUEST_TIMEOUT_MS = 30_000;
const KEEP_ALIVE_TIMEOUT_MS = 65_000;

const rexLogger: RexLogger = {
  debug: (message) => app.log.debug(message),
  info: (message) => app.log.info(message),
  warn: (message) => app.log.warn(message),
  error: (message) => app.log.error(message),
};
const rex = new RexClient({ socketPath: config.rexSocket, version: config.version, logger: rexLogger });

const sessions = new SessionModel(rex, rexLogger);
const streams = new StreamsManager({ client: rex, sessions, socketPath: config.rexSocket, logger: rexLogger });

const app = await buildApp({
  config,
  rex,
  streams,
  webDist: webDistPath(),
  logger: true,
  server: {
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    requestTimeout: REQUEST_TIMEOUT_MS,
    keepAliveTimeout: KEEP_ALIVE_TIMEOUT_MS,
  },
});
app.log.info(`Rex socket: ${config.rexSocket}`);
sessions.onSessionsChanged((list) => app.log.info(`Rex has ${list.length} sessions`));

closeWithGrace({ delay: 10_000, logger: app.log }, async ({ signal, err }) => {
  if (err) app.log.error({ err }, "closing after an uncaught error");
  else app.log.info(`closing on ${signal ?? "request"}`);
  await app.close();
});

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error({ err }, `Oriel cannot listen on ${config.host}:${config.port}`);
  process.exit(1);
}
rex.start();
