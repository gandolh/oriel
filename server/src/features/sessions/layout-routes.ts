import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import {
  chosenBlockSchema,
  newBlockSchema,
  newShellBodySchema,
  openedWindowSchema,
  renameWindowBodySchema,
  viewerIdSchema,
  viewerParamsSchema,
  type SessionWindow,
  type WindowLayout,
} from "@oriel/shared";
import { z } from "zod";
import { LayoutCalls, type RexClient, type RexLogger } from "../../domain/rex/index.js";
import type { StatusModel } from "../../domain/status/index.js";
import { ApiError } from "../../lib/errors.js";
import { layoutFailure, REX_DOWN } from "./failures.js";
import type { SessionFolders } from "./session-folders.js";

const MAX_BODY_BYTES = 1024;

const sessionParamsSchema = z.object({ sessionId: viewerIdSchema });
const windowParamsSchema = z.object({ sessionId: viewerIdSchema, windowId: viewerIdSchema });
const doneSchema = z.undefined();

export interface LayoutRoutesOptions {
  rex: Pick<RexClient, "call" | "getStatus">;
  status: Pick<StatusModel, "windows">;
  folders: Pick<SessionFolders, "startOf">;
  logger: RexLogger;
}

function holds(layout: WindowLayout | null, blockId: string): boolean {
  if (!layout) return false;
  if (layout.type === "block") return layout.blockId === blockId;
  return holds(layout.before, blockId) || holds(layout.after, blockId);
}

/**
 * A session's windows and blocks: made, closed, renamed, split and chosen. A choice is the page's own and never reaches
 * Rex, where it would switch every other client of the session; the answer names the block for the page to view.
 */
export const layoutRoutes: FastifyPluginAsyncZod<LayoutRoutesOptions> = async (app, options) => {
  const { rex, status, folders, logger } = options;
  const calls = new LayoutCalls(rex);

  async function told<T>(call: Promise<T>): Promise<T> {
    try {
      return await call;
    } catch (err) {
      throw layoutFailure(err, logger);
    }
  }

  function windowWith(sessionId: string, fits: (window: SessionWindow) => boolean): SessionWindow {
    if (rex.getStatus().state !== "ready") throw new ApiError("unavailable", REX_DOWN);
    const window = status.windows(sessionId).find(fits);
    if (!window) throw new ApiError("not_found", "Rex has no such tab or pane in this session");
    return window;
  }

  app.post(
    "/api/sessions/:sessionId/windows",
    {
      bodyLimit: MAX_BODY_BYTES,
      schema: { params: sessionParamsSchema, body: newShellBodySchema, response: { 200: openedWindowSchema } },
    },
    async ({ params: { sessionId }, body }) => {
      const directory = await folders.startOf(sessionId);
      return told(calls.newWindow(sessionId, body.idempotencyKey, directory));
    },
  );

  app.post(
    "/api/sessions/:sessionId/windows/:windowId/close",
    { bodyLimit: MAX_BODY_BYTES, schema: { params: windowParamsSchema, response: { 204: doneSchema } } },
    async ({ params }, reply) => {
      await told(calls.closeWindow(params.sessionId, params.windowId));
      return reply.status(204).send();
    },
  );

  app.post(
    "/api/sessions/:sessionId/windows/:windowId/rename",
    {
      bodyLimit: MAX_BODY_BYTES,
      schema: { params: windowParamsSchema, body: renameWindowBodySchema, response: { 204: doneSchema } },
    },
    async ({ params, body }, reply) => {
      await told(calls.renameWindow(params.sessionId, params.windowId, body.label));
      return reply.status(204).send();
    },
  );

  app.post(
    "/api/sessions/:sessionId/windows/:windowId/choose",
    { bodyLimit: MAX_BODY_BYTES, schema: { params: windowParamsSchema, response: { 200: chosenBlockSchema } } },
    async ({ params: { sessionId, windowId } }) => {
      const window = windowWith(sessionId, ({ id }) => id === windowId);
      return { windowId, blockId: window.focusedBlockId };
    },
  );

  for (const [path, direction] of [
    ["split-right", "horizontal"],
    ["split-down", "vertical"],
  ] as const) {
    app.post(
      `/api/sessions/:sessionId/blocks/:blockId/${path}`,
      {
        bodyLimit: MAX_BODY_BYTES,
        schema: { params: viewerParamsSchema, body: newShellBodySchema, response: { 200: newBlockSchema } },
      },
      async ({ params: { sessionId, blockId }, body }) => {
        const directory = await folders.startOf(sessionId);
        return told(calls.split(sessionId, blockId, direction, body.idempotencyKey, directory));
      },
    );
  }

  app.post(
    "/api/sessions/:sessionId/blocks/:blockId/close",
    { bodyLimit: MAX_BODY_BYTES, schema: { params: viewerParamsSchema, response: { 204: doneSchema } } },
    async ({ params }, reply) => {
      await told(calls.closeBlock(params.sessionId, params.blockId));
      return reply.status(204).send();
    },
  );

  app.post(
    "/api/sessions/:sessionId/blocks/:blockId/choose",
    { bodyLimit: MAX_BODY_BYTES, schema: { params: viewerParamsSchema, response: { 200: chosenBlockSchema } } },
    async ({ params: { sessionId, blockId } }) => {
      const window = windowWith(
        sessionId,
        ({ focusedBlockId, layout }) => focusedBlockId === blockId || holds(layout, blockId),
      );
      return { windowId: window.id, blockId };
    },
  );
};
