import { z } from "zod";

const TERMINATOR = Buffer.from("\x1b\\", "latin1");
const ESC = 0x1b;
const BACKSLASH = 0x5c;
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
 * Only `ESC _ rex1;<nonce>;` opens a message, and any ESC in its body other than the terminator `ESC \` ends it as
 * program bytes, as a terminal's parser would. A message with another nonce stays in the program bytes, unknown
 * types and bad JSON are skipped, and a body longer than 64 KiB is program bytes. Only an open message is held.
 */
export class Rex1Splitter {
  private readonly prefix: Buffer;
  private held: Buffer = Buffer.alloc(0);

  constructor(nonce: bigint) {
    this.prefix = Buffer.from(`\x1b_rex1;${nonce.toString()};`, "latin1");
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
    const hold = (from: number): StreamItem[] => {
      flushPlain(from);
      this.held = Buffer.from(buf.subarray(from));
      return items;
    };
    while (at < buf.length) {
      const esc = buf.indexOf(ESC, at);
      if (esc === -1) break;
      const available = Math.min(this.prefix.length, buf.length - esc);
      if (buf.compare(this.prefix, 0, available, esc, esc + available) !== 0) {
        at = esc + 1;
        continue;
      }
      if (available < this.prefix.length) return hold(esc);
      const bodyStart = esc + this.prefix.length;
      const found = buf.indexOf(ESC, bodyStart);
      const bodyEnd = found === -1 ? buf.length : found;
      if (bodyEnd - bodyStart > MAX_OPEN_SEQUENCE_BYTES) {
        at = esc + 1;
        continue;
      }
      if (bodyEnd + 1 >= buf.length) return hold(esc);
      if (buf[bodyEnd + 1] !== BACKSLASH) {
        at = bodyEnd;
        continue;
      }
      flushPlain(esc);
      plainFrom = bodyEnd + TERMINATOR.length;
      at = plainFrom;
      const message = parseMessage(buf.subarray(bodyStart, bodyEnd).toString("utf8"));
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
