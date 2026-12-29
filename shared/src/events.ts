import { z } from "zod";
import { rexStateSchema } from "./api.js";

/** The events socket at GET /api/events: the sessions' status and windows, pushed as they change. */
export const EVENTS_PROTOCOL = "oriel.events.v1";
export const EVENTS_PATH = "/api/events";

/** A terminal title, a status's app and its message are a program's text, cut to these many characters. */
export const STATUS_TITLE_MAX = 120;
export const STATUS_APP_MAX = 120;
export const STATUS_MSG_MAX = 200;
export const WINDOW_TITLE_MAX = 200;
/** At most this many `session` messages a second for one session; the latest wins. */
export const STATUS_UPDATES_PER_SECOND = 4;

export const EVENTS_CLOSE = {
  pageClosed: 1000,
  shuttingDown: 1001,
  unreadable: 1008,
  tooSlow: 4001,
  tooManySockets: 4002,
} as const;

/** What a program says it is doing, from the most urgent to the least. */
export const PROGRAM_STATES = ["blocked", "error", "working", "done", "idle"] as const;
export const programStateSchema = z.enum(PROGRAM_STATES);
export type ProgramState = z.infer<typeof programStateSchema>;

/** What a blocked program waits for. */
export const blockedKindSchema = z.enum(["permission", "question", "auth"]);
export type BlockedKind = z.infer<typeof blockedKindSchema>;

export const sessionStatusSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** The terminal title of the session's focused block; empty when none is set. Plain text. */
  focusedTitle: z.string(),
  state: programStateSchema,
  kind: blockedKindSchema.nullable(),
  /** One line from the program. Plain text. */
  msg: z.string().nullable(),
  progress: z.number().int().min(0).max(100).nullable(),
  app: z.string().nullable(),
  /** The session finished (left working or blocked) and the owner hasn't looked at it since. */
  unseen: z.boolean(),
  /** When the status came, by Rex's clock or, for a finish with no record left, Oriel's; RFC 3339. */
  updatedAt: z.string().nullable(),
  /** The ids of the session's terminals that hold a status record now. */
  reporting: z.array(z.string()),
});
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

/** How a window's blocks share its space: one block, or a split with a layout on each side. */
export type WindowLayout =
  | { type: "block"; blockId: string }
  | {
      type: "split";
      /** `horizontal` puts `before` on the left and `after` on the right, `vertical` puts `before` above. */
      direction: "horizontal" | "vertical";
      /** The part of the space `before` gets, 0 to 1. */
      ratio: number;
      before: WindowLayout;
      after: WindowLayout;
    };

const windowLayoutSchema: z.ZodType<WindowLayout> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("block"), blockId: z.string() }),
    z.object({
      type: z.literal("split"),
      direction: z.enum(["horizontal", "vertical"]),
      ratio: z.number().min(0).max(1),
      before: windowLayoutSchema,
      after: windowLayoutSchema,
    }),
  ]),
);

const sessionWindowSchema = z.object({
  id: z.string(),
  /** Rex gives a window nobody named a label made from its id, "Window 89abcdef". */
  label: z.string(),
  /** The title of the focused block's terminal; empty when none is set. Plain text. */
  title: z.string(),
  /** The one the session shows. */
  active: z.boolean(),
  /** A block that floats above the layout can have the focus; its id is then not in `layout`. */
  focusedBlockId: z.string().nullable(),
  /** Null when no block is in the layout. */
  layout: windowLayoutSchema.nullable(),
});
export type SessionWindow = z.infer<typeof sessionWindowSchema>;

/** A session as the feed carries it: its status and its windows. */
const feedSessionSchema = sessionStatusSchema.extend({
  /** In Rex's order; empty until Oriel has read the session from Rex. */
  windows: z.array(sessionWindowSchema),
});
export type FeedSession = z.infer<typeof feedSessionSchema>;

export const eventsServerMessageSchema = z.discriminatedUnion("type", [
  /** Whether Oriel is connected to Rex: sent first, then on each change. */
  z.object({ type: z.literal("rex"), state: rexStateSchema }),
  /** Every session, in Rex's order: sent on open and whenever a session comes, goes or moves. */
  z.object({ type: z.literal("sessions"), sessions: z.array(feedSessionSchema) }),
  /** One session whose status or windows changed. */
  z.object({ type: z.literal("session"), session: feedSessionSchema }),
]);
export type EventsServerMessage = z.infer<typeof eventsServerMessageSchema>;
