import {
  EVENTS_CLOSE,
  STATUS_UPDATES_PER_SECOND,
  type EventsServerMessage,
  type FeedSession,
  type SessionStatus,
} from "@oriel/shared";
import type { RexClient, RexState } from "../../domain/rex/index.js";
import type { StatusModel } from "../../domain/status/index.js";

export interface EventsSocket {
  send(data: string, callback: (err?: Error) => void): void;
  close(code: number, reason: string): void;
  on(event: "message", listener: () => void): unknown;
  on(event: "close", listener: () => void): unknown;
}

export interface EventsLimits {
  sockets: number;
  /** Bytes queued on one socket past which it is closed; the page opens it again and gets the whole list. */
  queuedBytes: number;
}

const DEFAULT_LIMITS: EventsLimits = { sockets: 64, queuedBytes: 1024 * 1024 };
const MIN_INTERVAL_MS = 1000 / STATUS_UPDATES_PER_SECOND;

export interface EventsHubOptions {
  status: Pick<StatusModel, "list" | "get" | "windows" | "onListChanged" | "onSessionChanged" | "onWindowsChanged">;
  rex: Pick<RexClient, "getStatus" | "onState">;
  limits?: Partial<EventsLimits>;
  now?: () => number;
}

class Subscriber {
  private queued = 0;
  private closed = false;
  private readonly socket: EventsSocket;
  private readonly limit: number;

  constructor(socket: EventsSocket, limit: number) {
    this.socket = socket;
    this.limit = limit;
  }

  send(text: string): void {
    if (this.closed) return;
    const bytes = Buffer.byteLength(text);
    if (this.queued + bytes > this.limit) {
      this.close(EVENTS_CLOSE.tooSlow, "too slow");
      return;
    }
    this.queued += bytes;
    try {
      this.socket.send(text, () => {
        this.queued -= bytes;
      });
    } catch {
      this.queued -= bytes;
    }
  }

  close(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.socket.close(code, reason);
    } catch {
      return;
    }
  }

  markClosed(): void {
    this.closed = true;
  }
}

/**
 * Every events socket: Rex's state and the whole list when one opens, then each session as its status or its
 * windows change, at most `STATUS_UPDATES_PER_SECOND` times a second per session with the latest winning, and the
 * whole list again when a session comes, goes or moves.
 */
export class EventsHub {
  private readonly options: EventsHubOptions;
  private readonly limits: EventsLimits;
  private readonly now: () => number;
  private readonly subscribers = new Set<Subscriber>();
  private readonly lastSent = new Map<string, { at: number; text: string }>();
  private readonly waiting = new Map<string, { session: FeedSession; timer: NodeJS.Timeout }>();
  private readonly unsubscribe: Array<() => void>;
  private rexState: RexState;
  private closed = false;

  constructor(options: EventsHubOptions) {
    this.options = options;
    this.limits = { ...DEFAULT_LIMITS, ...options.limits };
    this.now = options.now ?? (() => performance.now());
    this.rexState = options.rex.getStatus().state;
    this.unsubscribe = [
      options.status.onListChanged((list) => this.listChanged(list)),
      options.status.onSessionChanged((status) => this.sessionChanged(status)),
      options.status.onWindowsChanged((sessionId) => this.windowsChanged(sessionId)),
      options.rex.onState(({ state }) => {
        if (state === this.rexState) return;
        this.rexState = state;
        this.broadcast({ type: "rex", state });
      }),
    ];
  }

  count(): number {
    return this.subscribers.size;
  }

  connect(socket: EventsSocket): void {
    if (this.closed) {
      socket.close(EVENTS_CLOSE.shuttingDown, "Oriel is shutting down");
      return;
    }
    if (this.subscribers.size >= this.limits.sockets) {
      socket.close(EVENTS_CLOSE.tooManySockets, "too many event sockets");
      return;
    }
    const subscriber = new Subscriber(socket, this.limits.queuedBytes);
    this.subscribers.add(subscriber);
    socket.on("message", () => subscriber.close(EVENTS_CLOSE.unreadable, "this socket takes no messages"));
    socket.on("close", () => {
      subscriber.markClosed();
      this.subscribers.delete(subscriber);
    });
    subscriber.send(JSON.stringify({ type: "rex", state: this.rexState } satisfies EventsServerMessage));
    const sessions = this.options.status.list().map((status) => this.withWindows(status));
    subscriber.send(JSON.stringify({ type: "sessions", sessions } satisfies EventsServerMessage));
  }

  close(): void {
    this.closed = true;
    for (const off of this.unsubscribe) off();
    for (const { timer } of this.waiting.values()) clearTimeout(timer);
    this.waiting.clear();
    for (const subscriber of this.subscribers) subscriber.close(EVENTS_CLOSE.shuttingDown, "Oriel is shutting down");
    this.subscribers.clear();
  }

  private withWindows(status: SessionStatus): FeedSession {
    return { ...status, windows: this.options.status.windows(status.id) };
  }

  private listChanged(list: SessionStatus[]): void {
    for (const { timer } of this.waiting.values()) clearTimeout(timer);
    this.waiting.clear();
    const sessions = list.map((status) => this.withWindows(status));
    const at = this.now();
    this.lastSent.clear();
    for (const session of sessions) this.lastSent.set(session.id, { at, text: JSON.stringify(session) });
    this.broadcast({ type: "sessions", sessions });
  }

  private windowsChanged(sessionId: string): void {
    const status = this.options.status.get(sessionId);
    if (status) this.sessionChanged(status);
  }

  /** One change in Rex can be told twice, as a status and as windows: what the pages already have isn't sent again. */
  private sessionChanged(status: SessionStatus): void {
    const session = this.withWindows(status);
    const held = this.waiting.get(session.id);
    if (held) {
      held.session = session;
      return;
    }
    const last = this.lastSent.get(session.id);
    if (last?.text === JSON.stringify(session)) return;
    const due = (last?.at ?? -Infinity) + MIN_INTERVAL_MS;
    const now = this.now();
    if (now >= due) {
      this.sendSession(session);
      return;
    }
    const timer = setTimeout(() => {
      const latest = this.waiting.get(session.id)?.session ?? session;
      this.waiting.delete(session.id);
      this.sendSession(latest);
    }, due - now);
    this.waiting.set(session.id, { session, timer });
  }

  private sendSession(session: FeedSession): void {
    this.lastSent.set(session.id, { at: this.now(), text: JSON.stringify(session) });
    this.broadcast({ type: "session", session });
  }

  private broadcast(message: EventsServerMessage): void {
    const text = JSON.stringify(message);
    for (const subscriber of this.subscribers) subscriber.send(text);
  }
}
