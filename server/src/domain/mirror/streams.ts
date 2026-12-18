import type { Backoff } from "../../lib/backoff.js";
import { errorMessage } from "../../lib/errors.js";
import { DataStream, readFormat, type RexClient, type SessionModel, type StreamStatus } from "../rex/index.js";
import { silentLogger, type RexLogger } from "../rex/types.js";
import { BlockMirror, type BlockMirrorOptions, type MirrorState } from "./block-mirror.js";
import type { GhosttyModule } from "./ghostty/binding.js";

/** `tooLarge` is the block's size while it is too large for Oriel to keep a copy of, so nothing is drawn. */
export type BlockStreamState =
  | { state: "opening"; tooLarge?: { cols: number; rows: number } }
  | { state: "live" }
  | { state: "closed"; reason: string };

type Listener = (state: BlockStreamState) => void;

export interface StreamsManagerOptions {
  client: RexClient;
  ghostty: GhosttyModule;
  sessions: Pick<SessionModel, "attach">;
  socketPath: string;
  logger?: RexLogger;
  helloTimeoutMs?: number;
  backoff?: Backoff;
  mirror?: Pick<
    BlockMirrorOptions,
    "quietMs" | "historyLines" | "recentOutputBytes" | "openingBufferBytes" | "maxCells"
  >;
}

export interface BlockHandle {
  readonly mirror: BlockMirror;
  state(): BlockStreamState;
  onState(listener: Listener): () => void;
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

function describe(status: StreamStatus, mirror: BlockMirror): BlockStreamState {
  if (status.phase === "ended") return { state: "closed", reason: status.end?.reason ?? "ended" };
  if (status.phase === "idle" || status.phase === "connecting") return { state: "opening" };
  const state: MirrorState = mirror.getState();
  if (state === "too_large") return { state: "opening", tooLarge: mirror.size() };
  return state === "live" ? { state: "live" } : { state: "opening" };
}

function keyOf(sessionId: string, blockId: string): string {
  return JSON.stringify([sessionId, blockId]);
}

function same(a: BlockStreamState, b: BlockStreamState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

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
      for (const entry of this.entries.values()) entry.mirror.resumePendingWork();
    });
  }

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

  dropConnection(sessionId: string, blockId: string): void {
    this.entries.get(keyOf(sessionId, blockId))?.stream.dropConnection();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe();
    for (const entry of [...this.entries.values()]) this.drop(entry);
  }

  private open(key: string, sessionId: string, blockId: string): Entry {
    const { client, sessions, socketPath, ghostty } = this.options;
    let stream: DataStream | null = null;
    const mirror = new BlockMirror({
      ...this.options.mirror,
      ghostty,
      logger: this.log,
      format: { vt: () => readFormat(client, sessionId, blockId, "vt") },
      restart: () => stream?.start(),
    });
    stream = new DataStream({
      client,
      socketPath,
      sessionId,
      blockId,
      ensureAttached: () => sessions.attach(sessionId),
      logger: this.log,
      helloTimeoutMs: this.options.helloTimeoutMs,
      backoff: this.options.backoff,
      handlers: {
        onStartOver: () => mirror.startOver(),
        onSnapshot: (message, snapshot) => mirror.open(message, snapshot),
        onResize: (message) => mirror.resize(message),
        onTheme: (message) => mirror.setTheme(message),
        onChildExited: (code) => mirror.childExited(code),
        onBytes: (data) => mirror.bytes(data),
        onStatus: () => this.refresh(entry),
      },
    });
    const entry: Entry = { key, mirror, stream, holders: 1, last: { state: "opening" }, listeners: new Set() };
    mirror.onState(() => this.refresh(entry));
    this.entries.set(key, entry);
    entry.stream.start();
    return entry;
  }

  private refresh(entry: Entry): void {
    const next = describe(entry.stream.status(), entry.mirror);
    if (same(next, entry.last)) return;
    entry.last = next;
    for (const listener of [...entry.listeners]) {
      try {
        listener(next);
      } catch (err) {
        this.log.error(`a stream listener threw: ${errorMessage(err)}`);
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
