import { EVENTS_CLOSE, eventsServerMessageSchema, type FeedSession, type RexState } from "@oriel/shared";

export interface EventsSocket {
  close(code?: number, reason?: string): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
}

export type EventsSocketFactory = (url: string, protocols: string[]) => EventsSocket;

export interface EventsHandlers {
  rex(state: RexState): void;
  sessions(sessions: FeedSession[]): void;
  session(session: FeedSession): void;
  /** The socket dropped and opens again after `delayMs`, or stopped for good with a message for the owner. */
  dropped(next: { delayMs: number } | { message: string }): void;
}

export interface EventsConnectionOptions {
  url: string;
  protocols: () => string[];
  handlers: EventsHandlers;
  createSocket?: EventsSocketFactory;
}

/** The viewer socket's delays: 1, 2, 4, then every 10 seconds. */
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 10_000];

const STOPS: Record<number, string> = {
  [EVENTS_CLOSE.unreadable]: "Oriel couldn't read a message from this page. Reload the page.",
  [EVENTS_CLOSE.tooManySockets]: "Too many pages are open on Oriel. Close some, then reload.",
};

const browserSocket: EventsSocketFactory = (url, protocols) => new WebSocket(url, protocols);

/** The events socket: Rex's state and every session's status and windows, opened again after a drop. */
export class EventsConnection {
  private readonly options: EventsConnectionOptions;
  private readonly createSocket: EventsSocketFactory;
  private socket: EventsSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private stopped = false;

  constructor(options: EventsConnectionOptions) {
    this.options = options;
    this.createSocket = options.createSocket ?? browserSocket;
  }

  start(): void {
    if (this.stopped || this.socket) return;
    const socket = this.createSocket(this.options.url, this.options.protocols());
    this.socket = socket;
    socket.onmessage = (event) => this.receive(event.data);
    socket.onclose = (event) => this.closed(socket, event.code);
  }

  stop(): void {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.close(EVENTS_CLOSE.pageClosed);
    }
  }

  private receive(data: unknown): void {
    if (typeof data !== "string") return;
    let parsed: ReturnType<typeof eventsServerMessageSchema.safeParse>;
    try {
      parsed = eventsServerMessageSchema.safeParse(JSON.parse(data));
    } catch {
      return;
    }
    if (!parsed.success) return;
    this.attempt = 0;
    const { handlers } = this.options;
    const message = parsed.data;
    switch (message.type) {
      case "rex":
        handlers.rex(message.state);
        return;
      case "sessions":
        handlers.sessions(message.sessions);
        return;
      case "session":
        handlers.session(message.session);
        return;
    }
  }

  private closed(socket: EventsSocket, code: number): void {
    if (socket !== this.socket) return;
    this.socket = null;
    const stop = STOPS[code];
    if (stop !== undefined) {
      this.stopped = true;
      this.options.handlers.dropped({ message: stop });
      return;
    }
    const delayMs = RETRY_DELAYS_MS[Math.min(this.attempt, RETRY_DELAYS_MS.length - 1)] ?? 10_000;
    this.attempt += 1;
    this.options.handlers.dropped({ delayMs });
    this.retry = setTimeout(() => {
      this.retry = null;
      this.start();
    }, delayMs);
  }
}
