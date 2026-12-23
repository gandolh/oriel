import WebSocket from "ws";
import { z } from "zod";
import { backoffDelayMs, type Backoff } from "../../lib/backoff.js";
import { errorMessage } from "../../lib/errors.js";
import { decodeHandshakeReply, encodeHello, encodeResume } from "../../lib/handshake.js";
import { Rex1Splitter, type ResizeMessage, type ThemeMessage } from "../../lib/rex1.js";
import type { RexClient } from "./client.js";
import { RexDisconnected, RexError } from "./errors.js";
import { silentLogger, type RexLogger } from "./types.js";

export const TERMINAL_DATA_PROTOCOL = "rex.data.terminal.v1";
export const BLOCK_CLOSED_REASON = "block closed";
const DEFAULT_HELLO_TIMEOUT_MS = 5000;
const MAX_PAYLOAD_BYTES = 1_048_576;
const REJECT_ALREADY_CONNECTED = 0x02;
const CANCELED = "data provider canceled";
const HANDSHAKE_REJECTED = "data handshake rejected";
const FRESH_LIMIT = { count: 3, windowMs: 60_000 };
/** A snapshot over this is refused before the mirror decodes it, and handled as one that doesn't decode. */
const SNAPSHOT_MAX_BYTES = 32 * 1024 * 1024;

const ticketSchema = z.object({ ticket: z.string() });

export type StreamPhase = "idle" | "connecting" | "live" | "waiting" | "ended";
export type EndKind = "ended" | "block-closed" | "error" | "released";

export interface StreamEnd {
  kind: EndKind;
  reason: string;
}

export interface StreamStatus {
  phase: StreamPhase;
  end?: StreamEnd;
}

export interface StreamHandlers {
  onStartOver(): void;
  /** The snapshot ended at the first resize. `snapshot` is its bytes, or null when it was over the limit. */
  onSnapshot(message: ResizeMessage, snapshot: Buffer | null): void;
  onResize(message: ResizeMessage): void;
  onTheme(message: ThemeMessage): void;
  onChildExited(exitCode: number): void;
  onBytes(data: Buffer): void;
  onStatus(status: StreamStatus): void;
}

export interface DataStreamOptions {
  client: RexClient;
  socketPath: string;
  sessionId: string;
  blockId: string;
  ensureAttached: () => Promise<unknown>;
  handlers: StreamHandlers;
  logger?: RexLogger;
  helloTimeoutMs?: number;
  backoff?: Backoff;
  now?: () => number;
  freshLimit?: { count: number; windowMs: number };
  snapshotMaxBytes?: number;
}

export class DataStream {
  private readonly options: DataStreamOptions;
  private readonly log: RexLogger;
  private phase: StreamPhase = "idle";
  private end: StreamEnd | undefined;
  private attempt = 0;
  private socket: WebSocket | null = null;
  private token: Buffer | null = null;
  private resumeWindowMs = 0;
  private splitter: Rex1Splitter | null = null;
  private snapshotDone = false;
  private snapshotParts: Buffer[] = [];
  private snapshotBytes = 0;
  private bytesSinceWelcome = 0;
  private freshTried = false;
  private pendingFresh = false;
  private droppedAt = 0;
  private resumeFailures = 0;
  private freshTimes: number[] = [];
  private retryTimer: NodeJS.Timeout | null = null;
  private released = false;
  private readonly unsubscribe: () => void;

  constructor(options: DataStreamOptions) {
    this.options = options;
    this.log = options.logger ?? silentLogger;
    this.unsubscribe = options.client.onReset(({ resumed }) => this.onControlReset(resumed));
  }

  status(): StreamStatus {
    return this.end ? { phase: this.phase, end: this.end } : { phase: this.phase };
  }

  resumeOffset(): number {
    return this.bytesSinceWelcome;
  }

  dropConnection(): void {
    this.socket?.terminate();
  }

  start(): void {
    if (this.released) return;
    this.freshTried = false;
    void this.beginFresh();
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    this.unsubscribe();
    this.clearRetry();
    this.attempt += 1;
    this.detach(1000);
    if (this.phase !== "ended") this.finish({ kind: "released", reason: "released" });
  }

  private now(): number {
    return this.options.now ? this.options.now() : performance.now();
  }

  private setPhase(phase: StreamPhase): void {
    this.phase = phase;
    if (phase !== "ended") this.end = undefined;
    this.safely(() => this.options.handlers.onStatus(this.status()));
  }

  private finish(end: StreamEnd): void {
    this.end = end;
    this.phase = "ended";
    this.safely(() => this.options.handlers.onStatus(this.status()));
  }

  private endWithError(reason: string): void {
    this.endStream("error", reason, reason);
  }

  private endStream(kind: EndKind, reason: string, logged: string): void {
    this.log.warn(`stream of ${this.options.blockId} ended: ${logged}`);
    this.attempt += 1;
    this.detach(1000);
    this.clearRetry();
    this.pendingFresh = false;
    this.finish({ kind, reason });
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private detach(closeCode?: number): void {
    const socket = this.socket;
    this.socket = null;
    if (!socket) return;
    socket.removeAllListeners();
    socket.on("error", () => undefined);
    if (closeCode !== undefined && socket.readyState === WebSocket.OPEN) socket.close(closeCode);
    else socket.terminate();
  }

  private onControlReset(resumed: boolean): void {
    if (this.released || this.phase === "idle") return;
    if (this.phase === "ended") {
      if (this.end?.kind === "error") this.start();
      return;
    }
    if (!resumed || this.pendingFresh) this.start();
  }

  private requestFresh(why: string): void {
    if (this.freshTried) {
      this.endWithError(`${why}, and a fresh start was refused`);
      return;
    }
    void this.beginFresh();
  }

  private async beginFresh(): Promise<void> {
    if (this.released) return;
    this.attempt += 1;
    const id = this.attempt;
    this.clearRetry();
    this.detach(1000);
    this.setPhase("connecting");
    if (this.options.client.getStatus().state !== "ready") {
      this.pendingFresh = true;
      return;
    }
    this.pendingFresh = false;
    const wait = this.freshWaitMs();
    if (wait > 0) {
      const { count, windowMs } = this.options.freshLimit ?? FRESH_LIMIT;
      this.log.warn(
        `stream of ${this.options.blockId} started over ${count} times in ${windowMs / 1000} s; ` +
          `waiting ${Math.ceil(wait / 1000)} s before the next`,
      );
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (id === this.attempt) void this.beginFresh();
      }, wait);
      return;
    }
    try {
      await this.options.ensureAttached();
    } catch (err) {
      this.freshStepFailed(id, err, "session.attach", "the session could not be attached");
      return;
    }
    let ticket: string;
    try {
      const result = await this.options.client.call("data.connect", {
        session_id: this.options.sessionId,
        block_id: this.options.blockId,
        data_ref_id: "terminal",
        subprotocol: TERMINAL_DATA_PROTOCOL,
      });
      ticket = ticketSchema.parse(result).ticket;
    } catch (err) {
      this.freshStepFailed(id, err, "data.connect", "data.connect gave no ticket");
      return;
    }
    if (id !== this.attempt) return;
    const hello = encodeHello(ticket);
    if (!hello) {
      this.endWithError("data.connect gave a ticket of the wrong size");
      return;
    }
    this.freshTried = true;
    this.freshTimes.push(this.now());
    this.openSocket(id, hello, "hello");
  }

  private freshWaitMs(): number {
    const { count, windowMs } = this.options.freshLimit ?? FRESH_LIMIT;
    const now = this.now();
    this.freshTimes = this.freshTimes.filter((at) => now - at < windowMs);
    const oldest = this.freshTimes[0];
    return this.freshTimes.length < count || oldest === undefined ? 0 : oldest + windowMs - now;
  }

  private freshStepFailed(id: number, err: unknown, method: string, otherwise: string): void {
    if (id !== this.attempt) return;
    if (err instanceof RexDisconnected) {
      this.pendingFresh = true;
      return;
    }
    const reason = err instanceof RexError ? `${method} failed (${err.code})` : otherwise;
    // Rex has several codes for a session or a block that is gone, all with this status: nothing to try again.
    if (err instanceof RexError && err.status === 404) this.endStream("block-closed", BLOCK_CLOSED_REASON, reason);
    else this.endWithError(reason);
  }

  private resume(): void {
    const token = this.token;
    if (!token) {
      this.requestFresh("no token to resume with");
      return;
    }
    if (this.now() - this.droppedAt > this.resumeWindowMs) {
      this.requestFresh("the resume window passed");
      return;
    }
    this.attempt += 1;
    this.detach();
    this.setPhase("waiting");
    this.openSocket(this.attempt, encodeResume(token, this.bytesSinceWelcome), "resume");
  }

  private scheduleResumeRetry(): void {
    const delay = (this.options.backoff ?? backoffDelayMs)(this.resumeFailures);
    this.resumeFailures += 1;
    this.clearRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.released && this.phase === "waiting") this.resume();
    }, delay);
  }

  private openSocket(id: number, handshake: Buffer, kind: "hello" | "resume"): void {
    let socket: WebSocket;
    try {
      socket = new WebSocket(`ws+unix://${this.options.socketPath}:/api/data`, TERMINAL_DATA_PROTOCOL, {
        perMessageDeflate: false,
        maxPayload: MAX_PAYLOAD_BYTES,
      });
    } catch (err) {
      this.endWithError(`the data connection could not be opened: ${errorMessage(err)}`);
      return;
    }
    this.socket = socket;
    let replied = false;
    let timer: NodeJS.Timeout | null = null;
    const stale = (): boolean => id !== this.attempt || socket !== this.socket;

    socket.on("open", () => {
      socket.send(handshake);
      timer = setTimeout(() => {
        this.log.warn("Rex sent no data handshake reply in time");
        socket.terminate();
      }, this.options.helloTimeoutMs ?? DEFAULT_HELLO_TIMEOUT_MS);
    });
    socket.on("error", () => undefined);
    socket.on("message", (data, isBinary) => {
      if (stale() || !isBinary) return;
      const chunk = toBuffer(data);
      if (replied) {
        this.bytesSinceWelcome += chunk.length;
        this.onStreamBytes(chunk);
        return;
      }
      replied = true;
      if (timer) clearTimeout(timer);
      this.onHandshakeReply(chunk, kind);
    });
    socket.on("close", (code, reasonBuffer) => {
      if (timer) clearTimeout(timer);
      if (stale()) return;
      this.socket = null;
      const reason = reasonBuffer.toString("utf8");
      if (replied) this.onStreamClosed(code, reason);
      else this.onClosedBeforeReply(kind);
    });
  }

  private onHandshakeReply(message: Buffer, kind: "hello" | "resume"): void {
    const reply = decodeHandshakeReply(message);
    if (reply.kind === "invalid") {
      this.log.warn("Rex sent a data handshake reply that is not usable");
      this.detach();
      this.onClosedBeforeReply(kind);
      return;
    }
    if (reply.kind === "reject") {
      this.detach();
      this.onRejected(reply.reason, kind);
      return;
    }
    const { welcome } = reply;
    this.token = welcome.token;
    this.resumeWindowMs = welcome.resumeWindowMs;
    this.resumeFailures = 0;
    this.freshTried = false;
    if (kind === "hello") {
      this.bytesSinceWelcome = 0;
      this.splitter = new Rex1Splitter(welcome.nonce);
      this.snapshotDone = false;
      this.snapshotParts = [];
      this.snapshotBytes = 0;
      this.safely(() => this.options.handlers.onStartOver());
    }
    this.log.info(kind === "hello" ? `stream of ${this.options.blockId} opened` : "stream resumed");
    this.setPhase("live");
  }

  private onRejected(reason: number, kind: "hello" | "resume"): void {
    this.log.warn(`Rex refused the data ${kind} (reason 0x${reason.toString(16).padStart(2, "0")})`);
    if (kind === "resume") {
      this.requestFresh("the resume was refused");
      return;
    }
    if (reason === REJECT_ALREADY_CONNECTED && this.token) {
      this.droppedAt = this.now();
      this.resume();
      return;
    }
    this.endWithError(`the data connection was refused (0x${reason.toString(16).padStart(2, "0")})`);
  }

  private onClosedBeforeReply(kind: "hello" | "resume"): void {
    if (kind === "resume") {
      this.setPhase("waiting");
      this.scheduleResumeRetry();
      return;
    }
    if (this.options.client.getStatus().state !== "ready") {
      this.pendingFresh = true;
      return;
    }
    this.endWithError("the data connection closed before its handshake reply");
  }

  private onStreamClosed(code: number, reason: string): void {
    this.log.debug(`data connection closed (${code})`);
    if (reason === HANDSHAKE_REJECTED) {
      this.endWithError("Rex closed a stream it had welcomed as a rejected handshake");
    } else if (reason === CANCELED) {
      this.requestFresh("Rex canceled the stream");
    } else if (code === 1013) {
      this.requestFresh("Rex asked for a new stream");
    } else if (code === 4000) {
      this.finish({ kind: "block-closed", reason: BLOCK_CLOSED_REASON });
    } else if (code === 1000) {
      this.finish({ kind: "ended", reason: "the stream ended" });
    } else if (code === 1008 || code === 1011) {
      this.endWithError(reason || `the data provider failed (${code})`);
    } else {
      this.droppedAt = this.now();
      this.resume();
    }
  }

  private onStreamBytes(chunk: Buffer): void {
    const splitter = this.splitter;
    if (!splitter) return;
    const attempt = this.attempt;
    for (const item of splitter.push(chunk)) {
      // A handler may start the stream over; the rest of this chunk belongs to the old one.
      if (attempt !== this.attempt) return;
      if (item.kind === "bytes") {
        if (this.snapshotDone) this.safely(() => this.options.handlers.onBytes(item.data));
        else this.keepSnapshot(item.data);
        continue;
      }
      const { message } = item;
      if (message.type === "resize" && !this.snapshotDone) {
        this.snapshotDone = true;
        const snapshot = this.snapshotBytes > this.snapshotLimit() ? null : Buffer.concat(this.snapshotParts);
        this.snapshotParts = [];
        this.snapshotBytes = 0;
        this.safely(() => this.options.handlers.onSnapshot(message, snapshot));
      } else if (message.type === "resize") {
        this.safely(() => this.options.handlers.onResize(message));
      } else if (!this.snapshotDone) {
        continue;
      } else if (message.type === "theme") {
        this.safely(() => this.options.handlers.onTheme(message));
      } else {
        this.safely(() => this.options.handlers.onChildExited(message.exit_code));
      }
    }
  }

  private snapshotLimit(): number {
    return this.options.snapshotMaxBytes ?? SNAPSHOT_MAX_BYTES;
  }

  private keepSnapshot(data: Buffer): void {
    this.snapshotBytes += data.length;
    if (this.snapshotBytes > this.snapshotLimit()) {
      this.snapshotParts = [];
      return;
    }
    this.snapshotParts.push(data);
  }

  private safely(run: () => void): void {
    try {
      run();
    } catch (err) {
      this.log.error(`a stream handler threw: ${errorMessage(err)}`);
    }
  }
}

function toBuffer(data: WebSocket.RawData): Buffer {
  if (Array.isArray(data)) return Buffer.concat(data);
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  return data;
}
