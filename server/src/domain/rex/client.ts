import WebSocket from "ws";
import { backoffDelayMs } from "../../lib/backoff.js";
import { createIdMaker } from "../../lib/ids.js";
import { messageBytes } from "../../lib/message-size.js";
import { RexDisconnected, RexError } from "./errors.js";
import {
  CONTROL_PROTOCOL,
  eventMessageSchema,
  REX_API_REVISION,
  responseSchema,
  silentLogger,
  TERMINAL_CREATOR,
  toRexEvent,
  welcomeSchema,
  type RexEvent,
  type RexLogger,
  type RexStatus,
} from "./types.js";

const HELLO_TIMEOUT_MS = 5000;
const PING_INTERVAL_MS = 120_000;
const MAX_UNANSWERED_PINGS = 3;
const DEFAULT_CALL_TIMEOUT_MS = 30_000;
const NO_COMMON_REVISION = "no common API revision";
const OFFLINE_ERRORS = new Set(["ENOENT", "ECONNREFUSED"]);

export interface RexClientOptions {
  socketPath: string;
  version: string;
  logger?: RexLogger;
  pingIntervalMs?: number;
  helloTimeoutMs?: number;
  random?: () => number;
  backoff?: (attempt: number) => number;
}

export interface CallOptions {
  timeoutMs?: number;
  /**
   * For a call whose result is state (a view, a list): hold events while it is in flight, hand the payload to
   * `apply` as soon as it arrives, and drop the held events it `covers` that the result already includes.
   */
  state?: { covers: (event: RexEvent) => boolean; apply: (payload: unknown) => void };
}

export interface RexResponse {
  payload: unknown;
  seq: number;
}

export interface ResetInfo {
  resumed: boolean;
}

interface Pending {
  resolve(response: RexResponse): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
  state: CallOptions["state"];
}

type Listener<T> = (value: T) => void;

function listeners<T>(): {
  add(listener: Listener<T>): () => void;
  emit(value: T, onError: (err: unknown) => void): void;
} {
  const set = new Set<Listener<T>>();
  return {
    add(listener) {
      set.add(listener);
      return () => set.delete(listener);
    },
    emit(value, onError) {
      for (const listener of [...set]) {
        try {
          listener(value);
        } catch (err) {
          onError(err);
        }
      }
    },
  };
}

function isIncompatibleClose(code: number, reason: string): boolean {
  return code === 1008 && reason.startsWith(NO_COMMON_REVISION);
}

/** Oriel's one control connection to Rex: calls, events, reconnects with the token, and a state to report. */
export class RexClient {
  private readonly options: RexClientOptions;
  private readonly log: RexLogger;
  private readonly stateListeners = listeners<RexStatus>();
  private readonly eventListeners = listeners<RexEvent>();
  private readonly resetListeners = listeners<ResetInfo>();

  private status: RexStatus = { state: "connecting" };
  private socket: WebSocket | null = null;
  private token: string | null = null;
  private maxMessageBytes = 0;
  private nextId = createIdMaker();
  private pending = new Map<string, Pending>();
  private held: RexEvent[] = [];
  private statePending = 0;
  private attempt = 0;
  private started = false;
  private closed = false;
  private retryTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private helloTimer: NodeJS.Timeout | null = null;
  private unansweredPings = 0;

  constructor(options: RexClientOptions) {
    this.options = options;
    this.log = options.logger ?? silentLogger;
  }

  getStatus(): RexStatus {
    return { ...this.status };
  }

  onState(listener: Listener<RexStatus>): () => void {
    return this.stateListeners.add(listener);
  }

  onEvent(listener: Listener<RexEvent>): () => void {
    return this.eventListeners.add(listener);
  }

  /** Fires after every welcome, the first included: events in the gap are lost, so read state again. */
  onReset(listener: Listener<ResetInfo>): () => void {
    return this.resetListeners.add(listener);
  }

  start(): void {
    if (this.started || this.closed) return;
    this.started = true;
    this.connect();
  }

  /** Ends the client at once with a close frame. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    this.failPending(new RexDisconnected("The Rex client was closed."));
    this.held = [];
    if (socket) {
      socket.removeAllListeners();
      socket.on("error", () => undefined);
      if (socket.readyState === WebSocket.OPEN) socket.close(1000);
      else socket.terminate();
    }
  }

  /** Cuts the socket without a close frame, as a network loss would. A reconnect follows. */
  dropConnection(): void {
    this.socket?.terminate();
  }

  async call(method: string, payload: unknown = undefined, options: CallOptions = {}): Promise<unknown> {
    return (await this.request(method, payload, options)).payload;
  }

  callBlock(sessionId: string, blockId: string, method: string, args: unknown = undefined): Promise<unknown> {
    return this.call(`${TERMINAL_CREATOR}.${method}`, { session_id: sessionId, block_id: blockId, args });
  }

  request(method: string, payload: unknown = undefined, options: CallOptions = {}): Promise<RexResponse> {
    const socket = this.socket;
    if (this.status.state !== "ready" || !socket || socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new RexDisconnected());
    }
    const id = this.nextId();
    const text = JSON.stringify({ type: "request", id, method, payload });
    if (messageBytes(text) > this.maxMessageBytes) {
      return Promise.reject(
        new RexError("request_too_large", `The request to ${method} is over Rex's message limit.`, 413),
      );
    }
    return new Promise<RexResponse>((resolve, reject) => {
      const timeoutMs = options.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS;
      const timer = setTimeout(() => {
        this.settle(id)?.reject(new RexError("timeout", `${method} got no answer in ${timeoutMs} ms.`, 504));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, state: options.state });
      if (options.state) this.statePending += 1;
      this.log.debug(`call ${method} (${id})`);
      socket.send(text, (err) => {
        if (err) this.settle(id)?.reject(new RexDisconnected(err.message));
      });
    });
  }

  private settle(id: string): Pending | undefined {
    const entry = this.pending.get(id);
    if (!entry) return undefined;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if (entry.state) {
      this.statePending -= 1;
      if (this.statePending === 0) queueMicrotask(() => this.flushHeld());
    }
    return entry;
  }

  private failPending(error: Error): void {
    for (const id of [...this.pending.keys()]) this.settle(id)?.reject(error);
    this.statePending = 0;
  }

  private setStatus(status: RexStatus): void {
    const same =
      this.status.state === status.state &&
      this.status.apiRevision === status.apiRevision &&
      this.status.lastError === status.lastError;
    this.status = status;
    if (!same) this.stateListeners.emit({ ...status }, (err) => this.logListenerError(err));
  }

  private logListenerError(err: unknown): void {
    this.log.error(`a Rex client listener threw: ${err instanceof Error ? err.message : String(err)}`);
  }

  private connect(): void {
    if (this.closed) return;
    if (this.status.state !== "rex-down") this.setStatus({ state: "connecting" });
    const socket = new WebSocket(`ws+unix://${this.options.socketPath}:/api/control`, CONTROL_PROTOCOL, {
      perMessageDeflate: false,
    });
    this.socket = socket;
    let welcomed = false;
    let failed: string | null = null;

    socket.on("open", () => {
      const hello: Record<string, unknown> = {
        type: "hello",
        api_revision: REX_API_REVISION,
        client: { kind: "app", platform: "web", name: "Oriel", version: this.options.version },
      };
      if (this.token) hello["reconnect_token"] = this.token;
      socket.send(JSON.stringify(hello));
      this.helloTimer = setTimeout(() => {
        this.log.warn("Rex sent no welcome in time");
        socket.terminate();
      }, this.options.helloTimeoutMs ?? HELLO_TIMEOUT_MS);
    });

    socket.on("message", (data, isBinary) => {
      if (isBinary) return;
      const text = rawToString(data);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        this.log.warn("Rex sent a message that is not JSON");
        return;
      }
      if (!welcomed) {
        const welcome = welcomeSchema.safeParse(parsed);
        if (!welcome.success) {
          this.log.warn("Rex's first message was not a usable welcome");
          socket.terminate();
          return;
        }
        welcomed = true;
        this.onWelcome(welcome.data);
        return;
      }
      this.onMessage(parsed);
    });

    socket.on("pong", () => {
      this.unansweredPings = 0;
    });

    socket.on("error", (err: NodeJS.ErrnoException) => {
      failed = err.code ?? err.message;
      if (err.code && OFFLINE_ERRORS.has(err.code)) {
        this.log.info(`Rex is not reachable (${err.code})`);
      } else {
        this.log.warn(`Rex connection error: ${failed}`);
      }
    });

    socket.on("close", (code, reasonBuffer) => {
      if (socket !== this.socket || this.closed) return;
      this.socket = null;
      const reason = reasonBuffer.toString("utf8");
      this.onSocketClosed(code, reason, welcomed, failed);
    });
  }

  private onWelcome(welcome: ReturnType<typeof welcomeSchema.parse>): void {
    if (this.helloTimer) clearTimeout(this.helloTimer);
    this.helloTimer = null;
    this.maxMessageBytes = welcome.limits.max_message_bytes;
    if (welcome.client) this.token = welcome.client.reconnect_token;
    const resumed = welcome.client?.resumed === true;
    this.attempt = 0;
    this.held = [];
    this.setStatus({ state: "ready", apiRevision: welcome.api_revision ?? 0 });
    this.startPings();
    this.log.info(resumed ? "Rex connection resumed" : "Rex connection ready");
    this.resetListeners.emit({ resumed }, (err) => this.logListenerError(err));
  }

  private onMessage(parsed: unknown): void {
    const type = typeof parsed === "object" && parsed !== null ? (parsed as { type?: unknown }).type : undefined;
    if (type === "response") {
      const response = responseSchema.safeParse(parsed);
      if (!response.success) return;
      this.onResponse(response.data);
    } else if (type === "event") {
      const message = eventMessageSchema.safeParse(parsed);
      if (!message.success) return;
      this.handleEvent(toRexEvent(message.data));
    }
  }

  private onResponse(response: ReturnType<typeof responseSchema.parse>): void {
    const entry = this.settle(response.id);
    if (!entry) return;
    if (response.error) {
      const { code, message, status } = response.error;
      entry.reject(new RexError(code, message, status));
      return;
    }
    if (entry.state) {
      try {
        entry.state.apply(response.payload);
      } catch (err) {
        entry.reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      const { covers } = entry.state;
      this.held = this.held.filter((event) => !(event.seq <= response.seq && covers(event)));
    }
    entry.resolve({ payload: response.payload, seq: response.seq });
  }

  private handleEvent(event: RexEvent): void {
    this.log.debug(`event ${event.type}`);
    if (event.type === "client_call_requested" || event.type === "client_perform_requested") {
      this.refuse(event, "Oriel does not perform client actions.");
      return;
    }
    if (event.type === "client_prompt_requested") {
      this.refuse(event, "Oriel cannot show prompts yet.");
      return;
    }
    if (event.type === "client_prompt_ended") return;
    if (this.statePending > 0) {
      this.held.push(event);
      return;
    }
    this.eventListeners.emit(event, (err) => this.logListenerError(err));
  }

  private flushHeld(): void {
    if (this.statePending > 0) return;
    const events = this.held;
    this.held = [];
    for (const event of events) this.eventListeners.emit(event, (err) => this.logListenerError(err));
  }

  /** A `not_supported` reply takes only Oriel out: other apps keep showing a prompt, and an action doesn't wait. */
  private refuse(event: RexEvent, message: string): void {
    const callId =
      typeof event.payload === "object" && event.payload !== null
        ? (event.payload as { call_id?: unknown }).call_id
        : undefined;
    if (typeof callId !== "string") return;
    this.request("client.reply", {
      call_id: callId,
      error: { code: "not_supported", message },
    }).catch((err: unknown) => {
      this.log.debug(`refusing ${event.type} failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private startPings(): void {
    this.stopPings();
    this.unansweredPings = 0;
    const socket = this.socket;
    this.pingTimer = setInterval(() => {
      if (!socket) return;
      if (this.unansweredPings >= MAX_UNANSWERED_PINGS) {
        this.log.warn("Rex stopped answering pings");
        socket.terminate();
        return;
      }
      this.unansweredPings += 1;
      socket.ping();
    }, this.options.pingIntervalMs ?? PING_INTERVAL_MS);
  }

  private stopPings(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private clearTimers(): void {
    this.stopPings();
    if (this.helloTimer) clearTimeout(this.helloTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.helloTimer = null;
    this.retryTimer = null;
  }

  private onSocketClosed(code: number, reason: string, welcomed: boolean, failed: string | null): void {
    this.clearTimers();
    this.failPending(new RexDisconnected());
    this.held = [];
    if (isIncompatibleClose(code, reason)) {
      this.log.error(`Rex refused this client: ${reason}`);
      this.setStatus({ state: "incompatible", lastError: reason });
      return;
    }
    if (code === 1002 || code === 1003 || code === 1007 || code === 1009) {
      this.log.error(`Rex closed the connection for a protocol error (${code} ${reason}); this is a bug in Oriel`);
    } else if (code === 1008) {
      this.log.warn(`Rex closed the connection: ${reason}`);
    }
    const offline = failed !== null && !welcomed;
    if (offline) this.setStatus({ state: "rex-down", lastError: failed });
    else this.setStatus({ state: "connecting" });
    const delay = (this.options.backoff ?? ((n) => backoffDelayMs(n, this.options.random)))(this.attempt);
    this.attempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, delay);
  }
}

function rawToString(data: WebSocket.RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  return data.toString("utf8");
}
