import { z } from "zod";

export const KEY_HEADER = "x-oriel-key";
export const KEY_PROTOCOL_PREFIX = "oriel.key.";
export const CHALLENGE_HEADER = "x-oriel-challenge";
export const PROOF_HEADER = "x-oriel-proof";

export const rexStateSchema = z.enum(["connecting", "ready", "rex-down", "incompatible"]);
export type RexState = z.infer<typeof rexStateSchema>;

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  version: z.string(),
  rex: z.object({
    state: rexStateSchema,
    apiRevision: z.number().int().optional(),
  }),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const errorBodySchema = z.object({
  code: z.string(),
  message: z.string(),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

export const sessionRequestSchema = z.object({
  code: z.string().min(1).max(256),
});
export type SessionRequest = z.infer<typeof sessionRequestSchema>;

export const sessionKeySchema = z.object({
  key: z.string().min(1),
});
export type SessionKey = z.infer<typeof sessionKeySchema>;

export const sessionResponseSchema = z.object({
  signedIn: z.boolean(),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;
