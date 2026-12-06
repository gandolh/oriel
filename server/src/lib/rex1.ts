import { z } from "zod";

const PREFIX = Buffer.from("\x1b_rex1;", "latin1");
const TERMINATOR = Buffer.from("\x1b\\", "latin1");
const ESC = 0x1b;
export const MAX_OPEN_SEQUENCE_BYTES = 64 * 1024;

const resizeSchema = z.object({
  type: z.literal("resize"),
  cols: z.number().int().min(1).max(5000),
  rows: z.number().int().min(1).max(5000),
  cell_width_px: z.number().optional(),
  cell_height_px: z.number().optional(),
  owner: z.string().nullish(),
});

const themeSchema = z.looseObject({
  type: z.literal("theme"),
  foreground: z.string().nullish(),
  background: z.string().nullish(),
  cursor: z.string().nullish(),
  palette: z.array(z.string()).nullish(),
  scheme: z.enum(["light", "dark"]).nullish(),
});

const childExitedSchema = z.object({ type: z.literal("child_exited"), exit_code: z.number().int() });

const messageSchema = z.discriminatedUnion("type", [resizeSchema, themeSchema, childExitedSchema]);
export type Rex1Message = z.infer<typeof messageSchema>;
export type ResizeMessage = z.infer<typeof resizeSchema>;
export type ThemeMessage = z.infer<typeof themeSchema>;

export type StreamItem = { kind: "bytes"; data: Buffer } | { kind: "message"; message: Rex1Message };

/**
 * Splits a terminal stream into the program's bytes and Rex's `rex1` messages, whatever the chunk boundaries.
 * A message with another nonce stays in the program bytes, unknown types and bad JSON are skipped, and an
 * opened sequence with no terminator in 64 KiB is released as program bytes.
 */
export class Rex1Splitter {
  private readonly nonce: string;
  private held: Buffer = Buffer.alloc(0);

  constructor(nonce: bigint) {
    this.nonce = nonce.toString();
  }

  /** Bytes taken in but not yet delivered, because they may be the start of a message. */
  heldBytes(): number {
    return this.held.length;
  }

  push(chunk: Buffer): StreamItem[] {
    const buf = this.held.length > 0 ? Buffer.concat([this.held, chunk]) : chunk;
    this.held = Buffer.alloc(0);
    const items: StreamItem[] = [];
    let plainFrom = 0;
    let at = 0;
    const flushPlain = (to: number): void => {
      if (to > plainFrom) items.push({ kind: "bytes", data: buf.subarray(plainFrom, to) });
    };
    while (at < buf.length) {
      const esc = buf.indexOf(ESC, at);
      if (esc === -1) break;
      const available = Math.min(PREFIX.length, buf.length - esc);
      if (!buf.subarray(esc, esc + available).equals(PREFIX.subarray(0, available))) {
        at = esc + 1;
        continue;
      }
      if (available < PREFIX.length) {
        flushPlain(esc);
        this.held = Buffer.from(buf.subarray(esc));
        return items;
      }
      const end = buf.indexOf(TERMINATOR, esc + PREFIX.length);
      if (end === -1) {
        if (buf.length - esc > MAX_OPEN_SEQUENCE_BYTES) {
          at = esc + 1;
          continue;
        }
        flushPlain(esc);
        this.held = Buffer.from(buf.subarray(esc));
        return items;
      }
      const body = buf.subarray(esc + PREFIX.length, end).toString("utf8");
      const next = end + TERMINATOR.length;
      const split = body.indexOf(";");
      if (split === -1 || body.slice(0, split) !== this.nonce) {
        at = next;
        continue;
      }
      flushPlain(esc);
      plainFrom = next;
      at = next;
      const message = parseMessage(body.slice(split + 1));
      if (message) items.push({ kind: "message", message });
    }
    flushPlain(buf.length);
    return items;
  }
}

function parseMessage(json: string): Rex1Message | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = messageSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A `rex1` message as Rex writes it, for the fake Rex and tests. */
export function encodeRex1(nonce: bigint, message: Record<string, unknown>): Buffer {
  return Buffer.from(`\x1b_rex1;${nonce.toString()};${JSON.stringify(message)}\x1b\\`, "utf8");
}
