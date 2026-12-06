import { DataStream, readFormat, type RexClient, type SessionModel, type StreamStatus } from "../rex/index.js";
import { silentLogger, type RexLogger } from "../rex/types.js";
import { BlockMirror, type BlockMirrorOptions } from "./block-mirror.js";

export type BlockStreamState = { state: "opening" } | { state: "live" } | { state: "closed"; reason: string };

type Listener = (state: BlockStreamState) => void;

export interface StreamsManagerOptions {
  client: RexClient;
  sessions: Pick<SessionModel, "attach">;
  socketPath: string;
  logger?: RexLogger;
  helloTimeoutMs?: number;
  backoff?: (attempt: number) => number;
  mirror?: Pick<BlockMirrorOptions, "quietMs" | "scrollbackLines" | "recentOutputBytes" | "openingBufferBytes">;
}

/** What a holder of a block's stream gets: the mirror, the stream's state, and a way to let go. */
export interface BlockHandle {
  readonly mirror: BlockMirror;
  state(): BlockStreamState;
  onState(listener: Listener): () => void;
  /** Lets go of the block; the stream closes with 1000 when the last holder has. Safe to call twice. */
  release(): void;
}

interface Entry {
  key: string;
  stream: DataStream;
  mirror: BlockMirror;
  holders: number;
  last: BlockStreamState;
  listeners: Set<Listener>;
}

function describe(status: StreamStatus, mirrorLive: boolean): BlockStreamState {
  if (status.phase === "ended") return { state: "closed", reason: status.end?.reason ?? "ended" };
  if (status.phase === "idle" || status.phase === "connecting") return { state: "opening" };
  return mirrorLive ? { state: "live" } : { state: "opening" };
}

function keyOf(sessionId: string, blockId: string): string {
  return JSON.stringify([sessionId, blockId]);
}

function same(a: BlockStreamState, b: BlockStreamState): boolean {
  return a.state === b.state && (a.state !== "closed" || (b.state === "closed" && a.reason === b.reason));
}

/** One stream and one mirror per open block, however many holders there are. */
export class StreamsManager {
  private readonly options: StreamsManagerOptions;
  private readonly log: RexLogger;
  private readonly entries = new Map<string, Entry>();
  private readonly unsubscribe: () => void;
  private closed = false;

  constructor(options: StreamsManagerOptions) {
    this.options = options;
    this.log = options.logger ?? silentLogger;
    this.unsubscribe = options.client.onReset(({ resumed }) => {
      if (!resumed) return;
      for (const entry of this.entries.values()) entry.mirror.retrySeed();
    });
  }

  /** Opens the block's stream if no one holds it yet. A stream that ended with an error is started again. */
  acquire(sessionId: string, blockId: string): BlockHandle {
    if (this.closed) throw new Error("The streams manager is closed.");
    const key = keyOf(sessionId, blockId);
    let entry = this.entries.get(key);
    if (entry) {
      entry.holders += 1;
      const status = entry.stream.status();
      if (status.phase === "ended" && status.end?.kind === "error") entry.stream.start();
    } else {
      entry = this.open(key, sessionId, blockId);
    }
    return this.handleFor(entry);
  }

  /** Cuts a block's data connection with no close frame, as a network loss would. A resume follows. */
  dropConnection(sessionId: string, blockId: string): void {
    this.entries.get(keyOf(sessionId, blockId))?.stream.dropConnection();
  }

  /** Releases every stream with close 1000. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe();
    for (const entry of [...this.entries.values()]) this.drop(entry);
  }

  private open(key: string, sessionId: string, blockId: string): Entry {
    const { client, sessions, socketPath } = this.options;
    const mirror = new BlockMirror({
      ...this.options.mirror,
      logger: this.log,
      format: {
        vt: () => readFormat(client, sessionId, blockId, "vt"),
        text: () => readFormat(client, sessionId, blockId, "text"),
      },
    });
    const entry: Entry = {
      key,
      mirror,
      holders: 1,
      last: { state: "opening" },
      listeners: new Set(),
      stream: new DataStream({
        client,
        socketPath,
        sessionId,
        blockId,
        ensureAttached: () => sessions.attach(sessionId),
        logger: this.log,
        helloTimeoutMs: this.options.helloTimeoutMs,
        backoff: this.options.backoff,
        handlers: {
          onFresh: () => mirror.fresh(),
          onResize: (message, first) => mirror.resize(message, first),
          onTheme: (message) => mirror.setTheme(message),
          onChildExited: (code) => mirror.childExited(code),
          onBytes: (data) => mirror.bytes(data),
          onStatus: () => this.refresh(entry),
        },
      }),
    };
    mirror.onState(() => this.refresh(entry));
    this.entries.set(key, entry);
    entry.stream.start();
    return entry;
  }

  private refresh(entry: Entry): void {
    const next = describe(entry.stream.status(), entry.mirror.getState() === "live");
    if (same(next, entry.last)) return;
    entry.last = next;
    for (const listener of [...entry.listeners]) {
      try {
        listener(next);
      } catch (err) {
        this.log.error(`a stream listener threw: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private handleFor(entry: Entry): BlockHandle {
    let released = false;
    return {
      mirror: entry.mirror,
      state: () => entry.last,
      onState: (listener) => {
        entry.listeners.add(listener);
        return () => entry.listeners.delete(listener);
      },
      release: () => {
        if (released) return;
        released = true;
        entry.holders -= 1;
        if (entry.holders === 0) this.drop(entry);
      },
    };
  }

  private drop(entry: Entry): void {
    this.entries.delete(entry.key);
    entry.stream.release();
    entry.mirror.dispose();
    entry.listeners.clear();
  }
}
