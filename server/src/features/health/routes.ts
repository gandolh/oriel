import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { healthResponseSchema } from "@oriel/shared";

export interface HealthOptions {
  version: string;
}

export const healthRoutes: FastifyPluginAsyncZod<HealthOptions> = async (app, { version }) => {
  app.get("/api/health", { schema: { response: { 200: healthResponseSchema } } }, async () => ({
    ok: true as const,
    version,
  }));
};
