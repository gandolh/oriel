import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import type { FastifyContextConfig } from "fastify";
import { KEY_HEADER, sessionKeySchema, sessionRequestSchema, sessionResponseSchema } from "@oriel/shared";
import { z } from "zod";
import { ApiError } from "../../lib/errors.js";
import { headerValue, type Credentials } from "../../lib/credentials.js";

const MAX_BODY_BYTES = 1024;

export interface SessionRoutesOptions {
  credentials: Credentials;
}

export const sessionRoutes: FastifyPluginAsyncZod<SessionRoutesOptions> = async (app, { credentials }) => {
  const open = { access: "open" } satisfies FastifyContextConfig;
  app.post(
    "/api/session",
    {
      bodyLimit: MAX_BODY_BYTES,
      config: open,
      schema: { body: sessionRequestSchema, response: { 200: sessionKeySchema } },
    },
    async (request, reply) => {
      if (!credentials.redeemCode(request.body.code)) {
        throw new ApiError("unauthorized", "That sign-in link is not valid");
      }
      reply.header("Set-Cookie", credentials.signInCookie());
      return { key: credentials.key };
    },
  );

  app.get("/api/session", { config: open, schema: { response: { 200: sessionResponseSchema } } }, async (request) => ({
    signedIn: credentials.signedIn(request.headers.cookie, headerValue(request.headers[KEY_HEADER])),
  }));

  app.delete("/api/session", { schema: { response: { 204: z.undefined() } } }, async (_request, reply) => {
    reply.header("Set-Cookie", credentials.signOutCookie());
    return reply.status(204).send();
  });
};
