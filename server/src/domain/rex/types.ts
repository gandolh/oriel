import { z } from "zod";

export const REX_API_REVISION = 31;
export const CONTROL_PROTOCOL = "rex.control.v1";
export const TERMINAL_CREATOR = "com.superlogical.terminal";

export type RexState = "connecting" | "ready" | "rex-down" | "incompatible";

export interface RexStatus {
  state: RexState;
  apiRevision?: number;
  lastError?: string;
}

export interface RexLogger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export const silentLogger: RexLogger = { debug() {}, info() {}, warn() {}, error() {} };

export const welcomeSchema = z.object({
  type: z.literal("welcome"),
  protocol: z.literal(CONTROL_PROTOCOL),
  limits: z.object({ max_message_bytes: z.number().int().positive() }),
  client: z
    .object({ id: z.string(), reconnect_token: z.string(), resumed: z.boolean().optional() })
    .nullish(),
  api_revision: z.number().int().optional(),
});
export type Welcome = z.infer<typeof welcomeSchema>;

const errorBodySchema = z.object({ code: z.string(), message: z.string(), status: z.number() });

export const responseSchema = z.object({
  type: z.literal("response"),
  id: z.string(),
  seq: z.number().int().default(0),
  payload: z.unknown().optional(),
  error: errorBodySchema.nullish(),
});

export const eventMessageSchema = z.object({
  type: z.literal("event"),
  seq: z.number().int(),
  payload: z.object({ type: z.string(), payload: z.unknown().optional() }),
});

const sessionEventPayloadSchema = z.object({
  session_id: z.string(),
  event: z.object({ type: z.string(), payload: z.unknown().optional() }),
});

/** One server event, with a `session_event` unwrapped into its session id and inner event. */
export interface RexEvent {
  seq: number;
  sessionId: string | null;
  type: string;
  payload: unknown;
}

export function toRexEvent(message: z.infer<typeof eventMessageSchema>): RexEvent {
  const outer = message.payload;
  if (outer.type === "session_event") {
    const inner = sessionEventPayloadSchema.safeParse(outer.payload);
    if (inner.success) {
      return {
        seq: message.seq,
        sessionId: inner.data.session_id,
        type: inner.data.event.type,
        payload: inner.data.event.payload,
      };
    }
  }
  return { seq: message.seq, sessionId: null, type: outer.type, payload: outer.payload };
}

export const sessionSummarySchema = z.object({ session_id: z.string(), label: z.string() });
export type SessionSummary = z.infer<typeof sessionSummarySchema>;

const blockSchema = z.looseObject({
  block_id: z.string().nullable(),
  label: z.string().optional(),
  creator_name: z.string().optional(),
  flavor: z.string().optional(),
  host_id: z.string().optional(),
  owner: z.string().nullish(),
});

const layerSchema = z.looseObject({
  layer_id: z.string().nullable(),
  kind: z.string(),
  bounds: z.array(z.number()),
  state: z.string().optional(),
  layout: z.unknown(),
  blocks: z.array(blockSchema).nullable(),
});

const windowSchema = z.looseObject({
  window_id: z.string().nullable(),
  label: z.string().optional(),
  focused_block_id: z.string().nullish(),
  zoomed_block_id: z.string().nullish(),
  tiled_zoomed_block_id: z.string().nullish(),
  layers: z.array(layerSchema).nullable(),
});

export const sessionViewSchema = z.looseObject({
  revision: z.number().int(),
  session_id: z.string().nullable(),
  label: z.string().optional(),
  active_window_id: z.string().nullish(),
  windows: z.array(windowSchema).nullable().optional(),
});
export type SessionView = z.infer<typeof sessionViewSchema>;

export const bootstrapResultSchema = z.looseObject({
  attach_all: z.object({ sessions: z.array(sessionSummarySchema).nullable() }),
  attached_sessions: z.array(z.object({ session: sessionSummarySchema, view: sessionViewSchema })).nullish(),
});

export const attachResultSchema = z.looseObject({ view: sessionViewSchema });
export const listResultSchema = z.object({ sessions: z.array(sessionSummarySchema).nullable() });
