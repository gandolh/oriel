import { MOUSE_MODS, type MouseMod, type ViewerClientMessage } from "@oriel/shared";
import type { RexClient, RexLogger } from "../../domain/rex/index.js";
import { RexDisconnected, RexError } from "../../domain/rex/index.js";
import { errorMessage } from "../../lib/errors.js";

export type ReportError = (code: string, message: string) => void;

export interface InputQueueOptions {
  rex: Pick<RexClient, "call" | "callBlock">;
  sessionId: string;
  blockId: string;
  logger: RexLogger;
  maxEntries: number;
  maxTextBytes: number;
}

interface Entry {
  message: ViewerClientMessage;
  bytes: number;
  report: ReportError;
}

type MouseMessage = Extract<ViewerClientMessage, { type: "mouse" }>;
type WheelMessage = Extract<ViewerClientMessage, { type: "wheel" }>;

function textBytes(message: ViewerClientMessage): number {
  if (message.type === "input") return Buffer.byteLength(message.data);
  if (message.type === "paste") return Buffer.byteLength(message.text);
  return 0;
}

const isMotion = (message: ViewerClientMessage): boolean => message.type === "mouse" && message.action === "motion";

/** Modifiers as Rex writes a key's: `shift+ctrl`, in Rex's order. */
function rexMods(mods: readonly MouseMod[]): string {
  return MOUSE_MODS.filter((mod) => mods.includes(mod)).join("+");
}

function rexMouse(message: MouseMessage) {
  return {
    action: message.action,
    button: message.button ?? "unknown",
    buttons: message.buttons.length > 0 ? Object.fromEntries(message.buttons.map((button) => [button, true])) : null,
    x: message.x,
    y: message.y,
    mods: rexMods(message.mods),
  };
}

/** One notch: Rex writes one report per wheel event, whatever its delta. */
function rexWheel(message: WheelMessage) {
  return {
    delta_x: 0,
    delta_y: message.direction === "down" ? 1 : -1,
    delta_mode: "line",
    x: message.x,
    y: message.y,
    mods: rexMods(message.mods),
  };
}

export class InputQueue {
  private readonly options: InputQueueOptions;
  private readonly entries: Entry[] = [];
  private queuedBytes = 0;
  private running = false;
  private stopped = false;

  constructor(options: InputQueueOptions) {
    this.options = options;
  }

  push(message: ViewerClientMessage, report: ReportError): boolean {
    if (this.stopped) return false;
    if (isMotion(message)) return this.pushMotion(message, report);
    const bytes = textBytes(message);
    const { maxEntries, maxTextBytes } = this.options;
    if (this.entries.length >= maxEntries || this.queuedBytes + bytes > maxTextBytes) {
      report("busy", "Typing is arriving faster than Rex takes it; that input was dropped");
      return false;
    }
    this.entries.push({ message, bytes, report });
    this.queuedBytes += bytes;
    if (!this.running) void this.run();
    return true;
  }

  /**
   * A motion only says where the pointer is now: one still waiting is replaced by the newer, and a full queue
   * drops it without an error, so moves never crowd out a key or a click.
   */
  private pushMotion(message: ViewerClientMessage, report: ReportError): boolean {
    const last = this.entries.at(-1);
    if (last && isMotion(last.message)) {
      last.message = message;
      last.report = report;
      return true;
    }
    if (this.entries.length >= this.options.maxEntries) return false;
    this.entries.push({ message, bytes: 0, report });
    if (!this.running) void this.run();
    return true;
  }

  stop(): void {
    this.stopped = true;
    this.entries.length = 0;
    this.queuedBytes = 0;
  }

  private async run(): Promise<void> {
    this.running = true;
    for (let entry = this.entries.shift(); entry && !this.stopped; entry = this.entries.shift()) {
      this.queuedBytes -= entry.bytes;
      try {
        await this.send(entry.message);
      } catch (err) {
        this.reportFailure(entry, err);
      }
    }
    this.running = false;
  }

  private reportFailure(entry: Entry, err: unknown): void {
    const method = entry.message.type;
    if (err instanceof RexError) {
      entry.report(err.code, err.message);
    } else if (err instanceof RexDisconnected) {
      entry.report("rex_unavailable", "Rex is not connected; that input may not have arrived");
    } else {
      this.options.logger.error(`forwarding ${method} to Rex failed: ${errorMessage(err)}`);
      entry.report("internal", "Oriel could not forward that input; see its log");
    }
  }

  private async send(message: ViewerClientMessage): Promise<void> {
    const { rex, sessionId, blockId } = this.options;
    const target = { session_id: sessionId, block_id: blockId };
    switch (message.type) {
      case "input":
        await rex.callBlock(sessionId, blockId, "write", { data: message.data });
        return;
      case "key":
        await rex.call("client.key", {
          ...target,
          key: message.key,
          ...(message.prefix ? { prefix: message.prefix } : {}),
        });
        return;
      case "paste":
        await rex.call("block.event", { ...target, event: { type: "paste", payload: { text: message.text } } });
        return;
      case "focus":
        await rex.call("block.event", { ...target, event: { type: "focus", payload: { action: message.action } } });
        return;
      case "mouse":
        await rex.call("block.event", { ...target, event: { type: "mouse", payload: rexMouse(message) } });
        return;
      case "wheel":
        await rex.call("block.event", { ...target, event: { type: "wheel", payload: rexWheel(message) } });
        return;
      case "resize":
        if (message.claim)
          await rex.call("session.own_block", { session_id: sessionId, block_ids: [blockId], mode: "take" });
        await rex.callBlock(sessionId, blockId, "resize", { columns: message.cols, rows: message.rows });
        return;
    }
  }
}
