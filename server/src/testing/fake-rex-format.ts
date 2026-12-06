import type { FakeRex } from "./fake-rex.js";
import { FakeError } from "./fake-rex.js";

export interface FormatScript {
  vt: string;
  text: string;
}

export interface FormatHandle {
  script: FormatScript;
  /** The `args` of every format call, in order. */
  formatArgs: Array<Record<string, unknown>>;
  blobReads: number;
  /** When set, the next format call fails with this error code. */
  failNext: string | null;
  /** Delays every format reply, so a test can make output arrive during the call. */
  delayMs: number;
  /** Called with the kind just before the reply is built, so a test can change the script mid-call. */
  onCall: ((kind: string) => void) | null;
}

function slice(text: string, offset: number, maxBytes: number): string {
  const bytes = Buffer.from(text, "utf8");
  let end = Math.min(bytes.length, offset + maxBytes);
  while (end < bytes.length && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return bytes.subarray(offset, end).toString("utf8");
}

/** Answers `format` and `blob_read` from a script, in pages of at most `pageBytes` bytes. */
export function scriptFormat(fake: FakeRex, script: FormatScript, pageBytes: number): FormatHandle {
  const handle: FormatHandle = { script, formatArgs: [], blobReads: 0, failNext: null, delayMs: 0, onCall: null };
  let current = "";
  const creator = "com.superlogical.terminal";
  fake.on(`${creator}.format`, async (payload) => {
    const args = ((payload as { args?: Record<string, unknown> }).args ?? {}) as Record<string, unknown>;
    handle.formatArgs.push(args);
    const kind = args["format"] === "vt" ? "vt" : "text";
    handle.onCall?.(kind);
    if (handle.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, handle.delayMs));
    if (handle.failNext) {
      const code = handle.failNext;
      handle.failNext = null;
      return new FakeError(code, "scripted failure", 500);
    }
    current = kind === "vt" ? handle.script.vt : handle.script.text;
    const content = slice(current, 0, pageBytes);
    if (Buffer.byteLength(content) >= Buffer.byteLength(current))
      return { content, total: Buffer.byteLength(current), eof: true };
    return { content, id: 7, total: Buffer.byteLength(current), eof: false };
  });
  fake.on(`${creator}.blob_read`, (payload) => {
    handle.blobReads += 1;
    const args = (payload as { args: { id: number; offset: number } }).args;
    const data = slice(current, args.offset, pageBytes);
    return {
      id: args.id,
      data,
      total: Buffer.byteLength(current),
      eof: args.offset + Buffer.byteLength(data) >= Buffer.byteLength(current),
    };
  });
  return handle;
}
