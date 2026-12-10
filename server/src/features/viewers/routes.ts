import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { VIEWER_PROTOCOL, viewerParamsSchema } from "@oriel/shared";
import { z } from "zod";
import type { ViewerHubs } from "./hubs.js";

export interface ViewerRoutesOptions {
  hubs: ViewerHubs;
}

function offersViewerProtocol(header: string | undefined): boolean {
  return header?.split(",").some((entry) => entry.trim() === VIEWER_PROTOCOL) ?? false;
}

const upgradeHeadersSchema = z.looseObject({
  "sec-websocket-protocol": z.string().refine(offersViewerProtocol, { message: `must offer ${VIEWER_PROTOCOL}` }),
});

export const viewerRoutes: FastifyPluginAsyncZod<ViewerRoutesOptions> = async (app, { hubs }) => {
  app.get(
    "/api/sessions/:sessionId/blocks/:blockId/view",
    { websocket: true, schema: { params: viewerParamsSchema, headers: upgradeHeadersSchema } },
    (socket, request) => {
      hubs.connect(socket, request.params.sessionId, request.params.blockId);
    },
  );
};
