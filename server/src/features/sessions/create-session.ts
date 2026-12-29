import type { CreatedSession } from "@oriel/shared";
import { z } from "zod";
import { shellLayout, type RexClient } from "../../domain/rex/index.js";

const createResultSchema = z.looseObject({
  session_id: z.string(),
  initial_windows: z.array(z.looseObject({ block_ids: z.array(z.string()).nullable() })).nullish(),
});

export interface NewSession {
  /** Rex picks one when it is left out or empty. */
  label?: string | undefined;
  /** The folder its shell starts in. Rex picks it when it is left out. */
  directory?: string;
  idempotencyKey: string;
}

/** Makes a session with one window and one shell. */
export async function createSession(rex: Pick<RexClient, "call">, wanted: NewSession): Promise<CreatedSession> {
  const answer = await rex.call("session.create", {
    ...(wanted.label ? { label: wanted.label } : {}),
    initial_windows: [{ layout: shellLayout(wanted.directory) }],
    idempotency_key: wanted.idempotencyKey,
  });
  const result = createResultSchema.parse(answer);
  const blockId = result.initial_windows?.[0]?.block_ids?.[0];
  if (!blockId) throw new Error("session.create answered no block");
  return { id: result.session_id, blockId };
}
