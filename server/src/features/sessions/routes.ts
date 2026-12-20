import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import {
  attachedSessionSchema,
  createdSessionSchema,
  createSessionBodySchema,
  sessionListSchema,
  sessionStatusSchema,
  viewerIdSchema,
} from "@oriel/shared";
import { z } from "zod";
import {
  RexDisconnected,
  RexError,
  type RexClient,
  type RexLogger,
  type SessionModel,
  type SessionView,
} from "../../domain/rex/index.js";
import type { StatusModel } from "../../domain/status/index.js";
import { ApiError } from "../../lib/errors.js";

const SHELL = "com.superlogical.terminal.shell";
const MAX_BODY_BYTES = 1024;
const REX_DOWN = "Rex is not connected; Oriel keeps trying";

const createResultSchema = z.looseObject({
  session_id: z.string(),
  initial_windows: z.array(z.looseObject({ block_ids: z.array(z.string()).nullable() })).nullish(),
});

export interface SessionsRoutesOptions {
  rex: Pick<RexClient, "call" | "getStatus">;
  sessions: Pick<SessionModel, "sessions" | "attach">;
  status: Pick<StatusModel, "seen">;
  logger: RexLogger;
}

function focusedBlock(view: SessionView): string | null {
  const windows = view.windows ?? [];
  const active = windows.find((w) => w.window_id === view.active_window_id) ?? windows[0];
  return active?.focused_block_id ?? null;
}

function rexFailure(err: unknown, logger: RexLogger): ApiError {
  if (err instanceof RexDisconnected) return new ApiError("unavailable", REX_DOWN);
  if (err instanceof RexError) {
    if (err.code === "session_not_found" || err.code === "not_found") {
      return new ApiError("not_found", "Rex has no such session");
    }
    if (err.code === "conflict") return new ApiError("conflict", err.message);
  }
  logger.error(`a sessions call to Rex failed: ${err instanceof Error ? err.message : String(err)}`);
  return new ApiError("internal", "Rex refused the request; see Oriel's log");
}

export const sessionsRoutes: FastifyPluginAsyncZod<SessionsRoutesOptions> = async (app, options) => {
  const { rex, sessions, status, logger } = options;

  app.get("/api/sessions", { schema: { response: { 200: sessionListSchema } } }, async () => {
    if (rex.getStatus().state !== "ready") throw new ApiError("unavailable", REX_DOWN);
    return { sessions: sessions.sessions().map((s) => ({ id: s.session_id, label: s.label })) };
  });

  app.post(
    "/api/sessions",
    {
      bodyLimit: MAX_BODY_BYTES,
      schema: { body: createSessionBodySchema, response: { 200: createdSessionSchema } },
    },
    async (request) => {
      const { label, idempotencyKey } = request.body;
      let result: z.infer<typeof createResultSchema>;
      try {
        const answer = await rex.call("session.create", {
          ...(label ? { label } : {}),
          initial_windows: [{ layout: { block: { flavor: SHELL } } }],
          idempotency_key: idempotencyKey,
        });
        result = createResultSchema.parse(answer);
      } catch (err) {
        throw rexFailure(err, logger);
      }
      const blockId = result.initial_windows?.[0]?.block_ids?.[0];
      if (!blockId) throw rexFailure(new Error("session.create answered no block"), logger);
      return { id: result.session_id, blockId };
    },
  );

  app.post(
    "/api/sessions/:sessionId/attach",
    {
      schema: { params: z.object({ sessionId: viewerIdSchema }), response: { 200: attachedSessionSchema } },
    },
    async (request) => {
      let view: SessionView;
      try {
        view = await sessions.attach(request.params.sessionId);
      } catch (err) {
        throw rexFailure(err, logger);
      }
      return { id: request.params.sessionId, label: view.label ?? "", blockId: focusedBlock(view) };
    },
  );

  app.post(
    "/api/sessions/:sessionId/seen",
    {
      bodyLimit: MAX_BODY_BYTES,
      schema: { params: z.object({ sessionId: viewerIdSchema }), response: { 200: sessionStatusSchema } },
    },
    async (request) => {
      const seen = status.seen(request.params.sessionId);
      if (!seen) throw new ApiError("not_found", "Rex has no such session");
      return seen;
    },
  );
};
