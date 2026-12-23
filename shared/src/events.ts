import { z } from "zod";
import { rexStateSchema } from "./api.js";

/** The events socket at GET /api/events: the sessions' status, pushed as it changes. */
export const EVENTS_PROTOCOL = "oriel.events.v1";
export const EVENTS_PATH = "/api/events";

/** A terminal title, a status's app and its message are a program's text, cut to these many characters. */
export const STATUS_TITLE_MAX = 120;
export const STATUS_APP_MAX = 120;
export const STATUS_MSG_MAX = 200;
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

export const eventsServerMessageSchema = z.discriminatedUnion("type", [
  /** Whether Oriel is connected to Rex: sent first, then on each change. */
  z.object({ type: z.literal("rex"), state: rexStateSchema }),
  /** Every session, in Rex's order: sent on open and whenever a session comes, goes or moves. */
  z.object({ type: z.literal("sessions"), sessions: z.array(sessionStatusSchema) }),
  /** One session that changed. */
  z.object({ type: z.literal("session"), session: sessionStatusSchema }),
]);
export type EventsServerMessage = z.infer<typeof eventsServerMessageSchema>;
