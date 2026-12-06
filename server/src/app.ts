import { serializerCompiler, validatorCompiler } from "@fastify/type-provider-zod";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type { Config } from "./config.js";
import type { StreamsManager } from "./domain/mirror/index.js";
import type { RexClient } from "./domain/rex/index.js";
import { healthRoutes } from "./features/health/index.js";
import { errorsPlugin } from "./plugins/errors.js";
import { pagePlugin } from "./plugins/page.js";

export interface AppOptions {
  config: Pick<Config, "version">;
  webDist: string;
  rex: RexClient;
  streams?: Pick<StreamsManager, "close">;
  logger?: FastifyServerOptions["logger"];
  server?: Pick<FastifyServerOptions, "connectionTimeout" | "requestTimeout" | "keepAliveTimeout">;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ ...options.server, logger: options.logger ?? false });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(errorsPlugin);
  await app.register(pagePlugin, { webDist: options.webDist });

  app.addHook("onClose", async () => {
    options.streams?.close();
    options.rex.close();
  });

  await app.register(healthRoutes, { version: options.config.version, rexStatus: () => options.rex.getStatus() });

  return app;
}
