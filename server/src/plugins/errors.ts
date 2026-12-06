import type { ErrorBody } from "@oriel/shared";
import fp from "fastify-plugin";
import { hasZodFastifySchemaValidationErrors } from "@fastify/type-provider-zod";
import { ApiError, STATUS_OF, type ApiErrorCode } from "../lib/errors.js";

const INTERNAL_MESSAGE = "Oriel hit an error; see its log";

function codeOfStatus(status: number): ApiErrorCode {
  if (status === 404) return "not_found";
  return status >= 500 ? "internal" : "bad_request";
}

export const errorsPlugin = fp(
  async (app) => {
    app.setErrorHandler((error, request, reply) => {
      if (error instanceof ApiError) {
        const body: ErrorBody = { code: error.code, message: error.message };
        return reply.status(STATUS_OF[error.code]).send(body);
      }
      if (hasZodFastifySchemaValidationErrors(error)) {
        const message = error.validation.map((issue) => `${issue.instancePath || "request"}: ${issue.message}`);
        const body: ErrorBody = { code: "bad_request", message: message.join("; ") };
        return reply.status(400).send(body);
      }
      const status =
        typeof error === "object" && error !== null && "statusCode" in error ? error.statusCode : undefined;
      if (typeof status === "number" && status >= 400 && status < 500) {
        const body: ErrorBody = {
          code: codeOfStatus(status),
          message: error instanceof Error ? error.message : "bad request",
        };
        return reply.status(status).send(body);
      }
      request.log.error({ err: error }, "request failed");
      const body: ErrorBody = { code: "internal", message: INTERNAL_MESSAGE };
      return reply.status(500).send(body);
    });
  },
  { name: "errors" },
);
