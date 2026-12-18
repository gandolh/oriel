import type { FastifyPluginAsyncZod } from "@fastify/type-provider-zod";
import { EVENTS_PATH, EVENTS_PROTOCOL } from "@oriel/shared";
import { z } from "zod";
import type { EventsHub } from "./hub.js";

export interface EventsRoutesOptions {
  hub: EventsHub;
}

function offersEventsProtocol(header: string | undefined): boolean {
  return header?.split(",").some((entry) => entry.trim() === EVENTS_PROTOCOL) ?? false;
}

const upgradeHeadersSchema = z.looseObject({
  "sec-websocket-protocol": z.string().refine(offersEventsProtocol, { message: `must offer ${EVENTS_PROTOCOL}` }),
});

export const eventsRoutes: FastifyPluginAsyncZod<EventsRoutesOptions> = async (app, { hub }) => {
  app.get(EVENTS_PATH, { websocket: true, schema: { headers: upgradeHeadersSchema } }, (socket) => {
    hub.connect(socket);
  });
};
