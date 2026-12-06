import { z } from "zod";

export const rexStateSchema = z.enum(["connecting", "ready", "rex-down", "incompatible"]);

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
