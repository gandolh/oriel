import { z } from "zod";

export const SESSION_LABEL_MAX = 128;

export const sessionListItemSchema = z.object({ id: z.string(), label: z.string() });
export type SessionListItem = z.infer<typeof sessionListItemSchema>;

export const sessionListSchema = z.object({ sessions: z.array(sessionListItemSchema) });
export type SessionList = z.infer<typeof sessionListSchema>;

export const createSessionBodySchema = z.object({
  label: z.string().trim().max(SESSION_LABEL_MAX).optional(),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
});
export type CreateSessionBody = z.infer<typeof createSessionBodySchema>;

export const createdSessionSchema = z.object({ id: z.string(), blockId: z.string() });
export type CreatedSession = z.infer<typeof createdSessionSchema>;

export const attachedSessionSchema = z.object({ id: z.string(), label: z.string(), blockId: z.string().nullable() });
export type AttachedSession = z.infer<typeof attachedSessionSchema>;
