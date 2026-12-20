import closeWithGrace from "close-with-grace";
import { buildApp } from "./app.js";
import { GhosttyVendorError, loadVendoredGhostty, StreamsManager, type GhosttyModule } from "./domain/mirror/index.js";
import { RexClient, SessionModel, type RexLogger } from "./domain/rex/index.js";
import { StatusModel } from "./domain/status/index.js";
import { ConfigError, loadConfig, takeInheritedSockets, webDistPath, type Config } from "./config.js";
import { ListenError, listenOnHosts, listenOnInherited, type Adopt, type Bind } from "./listen.js";
import { loadSecret, SecretError } from "./lib/secret.js";

let config: Config;
let secret: string;
let ghostty: GhosttyModule;
try {
  config = loadConfig();
  secret = loadSecret(config.secretFile);
  ghostty = loadVendoredGhostty();
} catch (err) {
  if (!(err instanceof ConfigError || err instanceof SecretError || err instanceof GhosttyVendorError)) throw err;
  console.error(`Oriel cannot start:\n${err.message}`);
  process.exit(1);
}
const inherited = takeInheritedSockets();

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
const streams = new StreamsManager({ client: rex, ghostty, sessions, socketPath: config.rexSocket, logger: rexLogger });
const status = new StatusModel(rex, sessions, { logger: rexLogger });

const app = await buildApp({
  config,
  secret,
  rex,
  sessions,
  streams,
  status,
  webDist: webDistPath(),
  logger: true,
  server: {
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    requestTimeout: REQUEST_TIMEOUT_MS,
    keepAliveTimeout: KEEP_ALIVE_TIMEOUT_MS,
  },
});
app.log.info(`Rex socket: ${config.rexSocket}`);
app.log.info(`libghostty-vt ${ghostty.version}, checked against its manifest`);
sessions.onSessionsChanged((list) => app.log.info(`Rex has ${list.length} sessions`));

closeWithGrace({ delay: 10_000, logger: app.log }, async ({ signal, err }) => {
  if (err) app.log.error({ err }, "closing after an uncaught error");
  else app.log.info(`closing on ${signal ?? "request"}`);
  await app.close();
});

const bind: Bind = (server, host, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host, port, exclusive: true }, () => {
      resolve();
    });
  });

const adopt: Adopt = (server, fd) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ fd }, () => {
      resolve();
    });
  });

try {
  if (inherited === undefined) {
    await listenOnHosts(app, config.hosts, config.port, {
      first: (host, port) => app.listen({ host, port }),
      extra: bind,
    });
  } else {
    await listenOnInherited(app, inherited, config.port, adopt);
    app.log.info(`Serving the ${inherited.length} sockets systemd holds on port ${config.port}`);
  }
} catch (err) {
  if (!(err instanceof ListenError)) throw err;
  console.error(err.message);
  process.exit(1);
}
rex.start();
