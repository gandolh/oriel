import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { healthResponseSchema } from "@oriel/shared";
import type { RexStatus } from "../../domain/rex/index.js";

export interface HealthOptions {
  version: string;
  rexStatus: () => RexStatus;
}

export const healthRoutes: FastifyPluginAsyncZod<HealthOptions> = async (app, { version, rexStatus }) => {
  app.get("/api/health", { schema: { response: { 200: healthResponseSchema } } }, async () => {
    const { state, apiRevision } = rexStatus();
    return { ok: true as const, version, rex: { state, apiRevision } };
  });
};
