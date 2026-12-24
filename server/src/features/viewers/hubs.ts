import { VIEWER_CLOSE, viewerClientMessageSchema } from "@oriel/shared";
import type { StreamsManager } from "../../domain/mirror/index.js";
import { silentLogger, type RexClient, type RexLogger } from "../../domain/rex/index.js";
import { BlockHub } from "./hub.js";
import { InputQueue } from "./input-queue.js";
import { Viewer, type ViewerSocket } from "./viewer.js";

export interface ViewerLimits {
  perBlock: number;
  total: number;
  queuedBytes: number;
  inputEntries: number;
  inputBytes: number;
}

const DEFAULT_VIEWER_LIMITS: ViewerLimits = {
  perBlock: 32,
  total: 256,
  queuedBytes: 4 * 1024 * 1024,
  inputEntries: 256,
  inputBytes: 1024 * 1024,
};

export interface ViewerConnection extends ViewerSocket {
  on(event: "message", listener: (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => void): unknown;
  on(event: "close", listener: () => void): unknown;
}

export interface ViewerHubsOptions {
  streams: Pick<StreamsManager, "acquire">;
  rex: Pick<RexClient, "call" | "callBlock">;
  logger?: RexLogger;
  limits?: Partial<ViewerLimits>;
}

function toText(data: Buffer | ArrayBuffer | Buffer[]): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data).toString("utf8");
}

function parseMessage(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export class ViewerHubs {
  private readonly options: ViewerHubsOptions;
  private readonly limits: ViewerLimits;
  private readonly log: RexLogger;
  private readonly hubs = new Map<string, BlockHub>();
  /** Blocks whose last hub ended with a call still under way. */
  private readonly ending = new Map<string, Promise<void>>();
  private viewers = 0;
  private closed = false;

  constructor(options: ViewerHubsOptions) {
    this.options = options;
    this.limits = { ...DEFAULT_VIEWER_LIMITS, ...options.limits };
    this.log = options.logger ?? silentLogger;
  }

  count(): number {
    return this.viewers;
  }

  connect(socket: ViewerConnection, sessionId: string, blockId: string): void {
    const key = JSON.stringify([sessionId, blockId]);
    const existing = this.hubs.get(key);
    if (this.closed) {
      socket.close(VIEWER_CLOSE.shuttingDown, "Oriel is shutting down");
      return;
    }
    if (this.viewers >= this.limits.total || (existing?.size() ?? 0) >= this.limits.perBlock) {
      socket.close(VIEWER_CLOSE.tooManyViewers, "too many viewers");
      return;
    }
    const hub = existing ?? this.open(key, sessionId, blockId);
    const viewer = new Viewer(socket, (drained) => hub.rejoinDrained(drained));
    this.viewers += 1;
    socket.on("close", () => {
      viewer.markClosed();
      this.viewers -= 1;
      hub.remove(viewer);
    });
    socket.on("message", (data, isBinary) => {
      if (viewer.isClosed()) return;
      const parsed = isBinary ? undefined : viewerClientMessageSchema.safeParse(parseMessage(toText(data)));
      if (!parsed?.success) {
        viewer.close(VIEWER_CLOSE.unreadable, "a message Oriel can't read");
        return;
      }
      const { data: message } = parsed;
      const taken = hub.input.push(message, (code, text) => viewer.sendMessage({ type: "error", code, message: text }));
      if (taken && message.type === "focus") viewer.focused = message.action === "in";
    });
    hub.add(viewer);
  }

  close(): void {
    this.closed = true;
    for (const hub of [...this.hubs.values()]) hub.closeAll(VIEWER_CLOSE.shuttingDown, "Oriel is shutting down");
  }

  private open(key: string, sessionId: string, blockId: string): BlockHub {
    const handle = this.options.streams.acquire(sessionId, blockId);
    const after = this.ending.get(key);
    const hub: BlockHub = new BlockHub({
      handle,
      maxQueuedBytes: this.limits.queuedBytes,
      input: new InputQueue({
        rex: this.options.rex,
        sessionId,
        blockId,
        logger: this.log,
        maxEntries: this.limits.inputEntries,
        maxTextBytes: this.limits.inputBytes,
        ...(after ? { after } : {}),
      }),
      onEmpty: (quiet) => {
        if (this.hubs.get(key) === hub) this.hubs.delete(key);
        this.ending.set(key, quiet);
        void quiet.then(() => {
          if (this.ending.get(key) === quiet) this.ending.delete(key);
        });
      },
    });
    this.hubs.set(key, hub);
    return hub;
  }
}
