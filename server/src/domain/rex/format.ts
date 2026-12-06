import { z } from "zod";
import type { RexClient } from "./client.js";

const MAX_BYTES = 983_040;
const MAX_PARTS = 64;
const EXTRAS = [
  "charsets",
  "cursor",
  "hyperlink",
  "keyboard",
  "kitty_keyboard",
  "modes",
  "palette",
  "protection",
  "pwd",
  "scrolling_region",
  "style",
  "tabstops",
] as const;

const formatSchema = z.object({ content: z.string(), id: z.number().int().optional() });
const blobSchema = z.object({ data: z.string(), id: z.number().int(), eof: z.boolean() });

export type FormatKind = "vt" | "text";

/**
 * Reads a block's screen and scrollback through `format`, paged with `max_bytes` and `blob_read` (a reply
 * over 1 MiB fails, and `format` returns the whole scrollback). The vt form carries every `extra_*` option.
 */
export async function readFormat(
  client: RexClient,
  sessionId: string,
  blockId: string,
  kind: FormatKind,
): Promise<string> {
  const extras = kind === "vt" ? Object.fromEntries(EXTRAS.map((name) => [`extra_${name}`, true])) : {};
  const first = formatSchema.parse(
    await client.callBlock(sessionId, blockId, "format", { format: kind, ...extras, max_bytes: MAX_BYTES }),
  );
  const parts = [first.content];
  let bytes = Buffer.byteLength(first.content);
  let id = first.id;
  for (let part = 0; id !== undefined; part += 1) {
    if (part >= MAX_PARTS) throw new Error("The screen is too large to read in pages.");
    const next = blobSchema.parse(
      await client.callBlock(sessionId, blockId, "blob_read", { id, offset: bytes, max_bytes: MAX_BYTES }),
    );
    if (next.data.length === 0 && !next.eof) throw new Error("Rex returned an empty page before the end.");
    parts.push(next.data);
    bytes += Buffer.byteLength(next.data);
    id = next.eof ? undefined : next.id;
  }
  return parts.join("");
}
