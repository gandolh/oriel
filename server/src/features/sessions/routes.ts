import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import {
  attachedSessionSchema,
  createdSessionSchema,
  createSessionBodySchema,
  folderListSchema,
  sessionListSchema,
  sessionStatusSchema,
  viewerIdSchema,
} from "@oriel/shared";
import { z } from "zod";
import type { RexClient, RexLogger, SessionModel, SessionView } from "../../domain/rex/index.js";
import type { StatusModel } from "../../domain/status/index.js";
import { ApiError } from "../../lib/errors.js";
import { createSession } from "./create-session.js";
import { REX_DOWN, sessionFailure } from "./failures.js";
import { layoutRoutes } from "./layout-routes.js";
import { SessionFolders } from "./session-folders.js";

const MAX_BODY_BYTES = 1024;

export interface SessionsRoutesOptions {
  rex: Pick<RexClient, "call" | "getStatus">;
  sessions: Pick<SessionModel, "sessions" | "attach">;
  status: Pick<StatusModel, "seen" | "windows">;
  foldersFile: string;
  logger: RexLogger;
}

function focusedBlock(view: SessionView): string | null {
  const windows = view.windows ?? [];
  const active = windows.find((w) => w.window_id === view.active_window_id) ?? windows[0];
  return active?.focused_block_id ?? null;
}

export const sessionsRoutes: FastifyPluginAsyncZod<SessionsRoutesOptions> = async (app, options) => {
  const { rex, sessions, status, foldersFile, logger } = options;
  const folders = new SessionFolders({ rex, sessions, foldersFile, logger });

  await app.register(layoutRoutes, { rex, status, folders, logger });

  app.get("/api/sessions", { schema: { response: { 200: sessionListSchema } } }, async () => {
    if (rex.getStatus().state !== "ready") throw new ApiError("unavailable", REX_DOWN);
    return { sessions: sessions.sessions().map((s) => ({ id: s.session_id, label: s.label })) };
  });

  app.get("/api/folders", { schema: { response: { 200: folderListSchema } } }, async () => {
    if (rex.getStatus().state !== "ready") throw new ApiError("unavailable", REX_DOWN);
    return folders.list();
  });

  app.post(
    "/api/sessions",
    {
      bodyLimit: MAX_BODY_BYTES,
      schema: { body: createSessionBodySchema, response: { 200: createdSessionSchema } },
    },
    async (request) => {
      const { label, folder, idempotencyKey } = request.body;
      try {
        return folder
          ? await folders.make(folder, idempotencyKey)
          : await createSession(rex, { label, idempotencyKey });
      } catch (err) {
        throw sessionFailure(err, logger);
      }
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
        throw sessionFailure(err, logger);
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
