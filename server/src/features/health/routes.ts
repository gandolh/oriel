import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { healthResponseSchema } from "@oriel/shared";
import type { RexStatus } from "../../domain/rex/index.js";
import { CHALLENGE_HEADER, headerValue, PROOF_HEADER, type Credentials } from "../../lib/credentials.js";

export interface HealthOptions {
  version: string;
  rexStatus: () => RexStatus;
  credentials: Pick<Credentials, "proofFor">;
}

export const healthRoutes: FastifyPluginAsyncZod<HealthOptions> = async (app, { version, rexStatus, credentials }) => {
  app.get("/api/health", { schema: { response: { 200: healthResponseSchema } } }, async (request, reply) => {
    const proof = credentials.proofFor(headerValue(request.headers[CHALLENGE_HEADER]), request.socket.localAddress);
    if (proof !== undefined) reply.header(PROOF_HEADER, proof);
    const { state, apiRevision } = rexStatus();
    return { ok: true as const, version, rex: { state, apiRevision } };
  });
};
