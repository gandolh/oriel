import {
  VIEWER_CLOSE,
  VIEWER_TOO_LARGE,
  viewerServerMessageSchema,
  type BlockTheme,
  type CellSize,
  type ViewerClientMessage,
  type ViewerServerMessage,
} from "@oriel/shared";
import { afterClose } from "./closes";

export interface SocketLike {
  binaryType: BinaryType;
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((event: Event) => void) | null;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((event: CloseEvent) => void) | null;
}

export type SocketFactory = (url: string, protocols: string[]) => SocketLike;

type Snapshot = Extract<ViewerServerMessage, { type: "snapshot" }>;

export type ConnectionStatus =
  | { kind: "connecting" }
  | { kind: "opening"; tooLarge?: { cols: number; rows: number } }
  | { kind: "live" }
  | { kind: "retrying"; delayMs: number }
  | { kind: "stopped"; message: string | null };

export interface ViewerEvents {
  status(status: ConnectionStatus): void;
  snapshot(snapshot: Snapshot): void;
  bytes(data: Uint8Array): void;
  resize(cols: number, rows: number, cell?: CellSize): void;
  theme(theme: BlockTheme): void;
  exited(code: number): void;
  error(code: string, message: string): void;
}

export interface ViewerConnectionOptions {
  url: string;
  protocols: () => string[];
  events: ViewerEvents;
  createSocket?: SocketFactory;
}

const OPEN = 1;

const browserSocket: SocketFactory = (url, protocols) => new WebSocket(url, protocols);

/** One viewer socket for one block, opened again after a drop as `afterClose` says. */
export class ViewerConnection {
  private readonly options: ViewerConnectionOptions;
  private readonly createSocket: SocketFactory;
  private socket: SocketLike | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private stopped = false;

  constructor(options: ViewerConnectionOptions) {
    this.options = options;
    this.createSocket = options.createSocket ?? browserSocket;
  }

  start(): void {
    if (this.stopped || this.socket) return;
    this.options.events.status({ kind: "connecting" });
    const socket = this.createSocket(this.options.url, this.options.protocols());
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    socket.onmessage = (event) => this.receive(event.data);
    socket.onclose = (event) => this.closed(socket, event.code);
  }

  /** Sends one message; false when the socket isn't open (the message is dropped). */
  send(message: ViewerClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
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
      socket.close(VIEWER_CLOSE.pageClosed);
    }
  }

  private receive(data: unknown): void {
    const { events } = this.options;
    if (data instanceof ArrayBuffer) {
      events.bytes(new Uint8Array(data));
      return;
    }
    if (typeof data !== "string") return;
    let parsed: ReturnType<typeof viewerServerMessageSchema.safeParse>;
    try {
      parsed = viewerServerMessageSchema.safeParse(JSON.parse(data));
    } catch {
      return;
    }
    if (!parsed.success) return;
    const message = parsed.data;
    switch (message.type) {
      case "state":
        if (message.state !== "opening") return;
        if (message.reason === VIEWER_TOO_LARGE && message.cols !== undefined && message.rows !== undefined) {
          events.status({ kind: "opening", tooLarge: { cols: message.cols, rows: message.rows } });
        } else {
          events.status({ kind: "opening" });
        }
        return;
      case "snapshot":
        this.attempt = 0;
        events.snapshot(message);
        events.status({ kind: "live" });
        return;
      case "resize":
        events.resize(message.cols, message.rows, message.cell);
        return;
      case "theme":
        events.theme(message.theme);
        return;
      case "exited":
        events.exited(message.code);
        return;
      case "error":
        events.error(message.code, message.message);
        return;
    }
  }

  private closed(socket: SocketLike, code: number): void {
    if (socket !== this.socket) return;
    this.socket = null;
    const outcome = afterClose(code, this.attempt);
    if (outcome.kind === "stop") {
      this.stopped = true;
      this.options.events.status({ kind: "stopped", message: outcome.message });
      return;
    }
    this.attempt += 1;
    this.options.events.status({ kind: "retrying", delayMs: outcome.delayMs });
    this.retry = setTimeout(() => {
      this.retry = null;
      this.start();
    }, outcome.delayMs);
  }
}
