import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { FakeData } from "./fake-rex-data.js";

export interface FakeContext {
  /** The connection the request came in on. */
  connection: FakeConnection;
  /** The seq of the last event queued on this connection when the request arrived. */
  seqAtArrival: number;
}

export class FakeError {
  readonly code: string;
  readonly message: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    this.code = code;
    this.message = message;
    this.status = status;
  }
}

/** A handler result that sets the response's `seq` instead of using the one at arrival. */
export class WithSeq {
  readonly payload: unknown;
  readonly seq: number;

  constructor(payload: unknown, seq: number) {
    this.payload = payload;
    this.seq = seq;
  }
}

export type FakeHandler = (payload: unknown, context: FakeContext) => unknown;

export interface FakeConnection {
  readonly hello: Record<string, unknown>;
  readonly resumed: boolean;
  readonly clientId: string;
  push(event: { type: string; payload?: unknown }): number;
  sendRaw(message: unknown): void;
  pushSessionEvent(sessionId: string, event: { type: string; payload?: unknown }): number;
  seq(): number;
}

interface Connection extends FakeConnection {
  socket: WebSocket;
  lastSeq: number;
}

export interface FakeRexOptions {
  maxMessageBytes?: number;
  apiRevision?: number;
}

/** A Rex stand-in on a unix socket in a temp folder: hello and welcome, scripted methods, pushed events, drops. */
export class FakeRex {
  readonly requests: Array<{ method: string; payload: unknown }> = [];
  readonly connections: Connection[] = [];
  readonly tokens: string[] = [];
  /** How many hellos have arrived, refused ones included. */
  helloCount = 0;
  /** The data side: tickets and one scripted stream per block. */
  readonly data = new FakeData();

  private folder = "";
  private path = "";
  private http: Server | null = null;
  private wss: WebSocketServer | null = null;
  private dataWss: WebSocketServer | null = null;
  private readonly handlers = new Map<string, FakeHandler>();
  private readonly clients = new Map<string, string>();
  private pendingClose: { code: number; reason: string } | null = null;
  private counter = 0;
  private readonly options: Required<FakeRexOptions>;

  constructor(options: FakeRexOptions = {}) {
    this.handlers.set("data.connect", (payload) => {
      const blockId = (payload as { block_id?: unknown } | null)?.block_id;
      if (typeof blockId !== "string") return new FakeError("invalid_argument", "block_id is required", 400);
      return { ticket: this.data.issueTicket(blockId) };
    });
    this.options = { maxMessageBytes: options.maxMessageBytes ?? 1_048_576, apiRevision: options.apiRevision ?? 31 };
  }

  get socketPath(): string {
    return this.path;
  }

  /** Makes a folder to hold the socket without listening yet, so a client can be pointed at a missing socket. */
  async reserve(): Promise<string> {
    if (!this.folder) {
      this.folder = await mkdtemp(join(tmpdir(), "oriel-fake-rex-"));
      this.path = join(this.folder, "server.sock");
    }
    return this.path;
  }

  async listen(): Promise<void> {
    await this.reserve();
    const http = createServer();
    const wss = new WebSocketServer({
      noServer: true,
      handleProtocols: (protocols) => (protocols.has("rex.control.v1") ? "rex.control.v1" : false),
    });
    wss.on("connection", (socket) => this.accept(socket));
    const dataWss = new WebSocketServer({
      noServer: true,
      handleProtocols: (protocols) => (protocols.has("rex.data.terminal.v1") ? "rex.data.terminal.v1" : false),
    });
    dataWss.on("connection", (socket) => this.data.accept(socket));
    http.on("upgrade", (request, socket, head) => {
      const target = request.url === "/api/data" ? dataWss : request.url === "/api/control" ? wss : null;
      if (!target) {
        socket.destroy();
        return;
      }
      target.handleUpgrade(request, socket, head, (ws) => target.emit("connection", ws, request));
    });
    this.http = http;
    this.wss = wss;
    this.dataWss = dataWss;
    await new Promise<void>((resolve, reject) => {
      http.once("error", reject);
      http.listen(this.path, resolve);
    });
  }

  on(method: string, handler: FakeHandler): void {
    this.handlers.set(method, handler);
  }

  /** Closes the next connection with this code as soon as its hello arrives, with no welcome. */
  closeNextHelloWith(code: number, reason: string): void {
    this.pendingClose = { code, reason };
  }

  /** Cuts every connection with no close frame. The fake keeps each client so a token can resume it. */
  drop(): void {
    for (const connection of this.connections) connection.socket.terminate();
  }

  /** Closes every connection with a close frame carrying this code. */
  closeWith(code: number, reason: string): void {
    for (const connection of this.connections) connection.socket.close(code, reason);
  }

  /** Forgets every client, so the next token is unknown and `resumed` is false. */
  forgetClients(): void {
    this.clients.clear();
  }

  latest(): Connection {
    const connection = this.connections.at(-1);
    if (!connection) throw new Error("no connection yet");
    return connection;
  }

  /** Stops listening and cuts every connection, keeping the folder so `listen()` can bring Rex back. */
  async halt(): Promise<void> {
    for (const connection of this.connections) connection.socket.terminate();
    this.data.terminateAll();
    this.wss?.close();
    this.dataWss?.close();
    await new Promise<void>((resolve) => {
      if (!this.http) return resolve();
      this.http.close(() => resolve());
      this.http.closeAllConnections();
    });
    this.http = null;
    this.wss = null;
    this.dataWss = null;
  }

  async stop(): Promise<void> {
    await this.halt();
    if (this.folder) await rm(this.folder, { recursive: true, force: true });
    this.folder = "";
  }

  private accept(socket: WebSocket): void {
    let connection: Connection | null = null;
    socket.on("message", (data) => {
      const message: unknown = JSON.parse(String(data));
      if (typeof message !== "object" || message === null) return;
      const body = message as Record<string, unknown>;
      if (body["type"] === "hello") {
        this.helloCount += 1;
        connection = this.welcome(socket, body);
      } else if (body["type"] === "request" && connection) {
        void this.answer(connection, body);
      }
    });
    socket.on("close", () => {
      const index = this.connections.findIndex((c) => c.socket === socket);
      if (index !== -1) this.connections.splice(index, 1);
    });
  }

  private welcome(socket: WebSocket, hello: Record<string, unknown>): Connection | null {
    if (this.pendingClose) {
      const { code, reason } = this.pendingClose;
      this.pendingClose = null;
      socket.close(code, reason);
      return null;
    }
    const sent = hello["reconnect_token"];
    const known = typeof sent === "string" ? this.clients.get(sent) : undefined;
    const clientId = known ?? `client:${++this.counter}`;
    if (typeof sent === "string") this.clients.delete(sent);
    const token = `tok-${randomBytes(9).toString("hex")}`;
    this.clients.set(token, clientId);
    this.tokens.push(token);
    const connection: Connection = {
      socket,
      hello,
      resumed: known !== undefined,
      clientId,
      lastSeq: 0,
      seq: () => connection.lastSeq,
      push: (event) => {
        connection.lastSeq += 1;
        socket.send(JSON.stringify({ type: "event", seq: connection.lastSeq, payload: event }));
        return connection.lastSeq;
      },
      sendRaw: (message) => socket.send(JSON.stringify(message)),
      pushSessionEvent: (sessionId, event) =>
        connection.push({ type: "session_event", payload: { session_id: sessionId, event } }),
    };
    this.connections.push(connection);
    socket.send(
      JSON.stringify({
        type: "welcome",
        protocol: "rex.control.v1",
        limits: { max_message_bytes: this.options.maxMessageBytes },
        client: { id: clientId, reconnect_token: token, resumed: connection.resumed },
        api_revision: this.options.apiRevision,
      }),
    );
    socket.on("close", (code) => {
      if (code === 1000) this.clients.delete(token);
    });
    return connection;
  }

  private async answer(connection: Connection, request: Record<string, unknown>): Promise<void> {
    const id = String(request["id"]);
    const method = String(request["method"]);
    this.requests.push({ method, payload: request["payload"] });
    const handler = this.handlers.get(method);
    const seqAtArrival = connection.lastSeq;
    let reply: Record<string, unknown>;
    try {
      if (!handler) throw new FakeError("method_not_found", `no handler for ${method}`, 404);
      const result = await handler(request["payload"], { connection, seqAtArrival });
      if (result instanceof FakeError) throw result;
      const withSeq = result instanceof WithSeq ? result : new WithSeq(result, seqAtArrival);
      reply = { type: "response", id, seq: withSeq.seq, payload: withSeq.payload };
    } catch (err) {
      if (!(err instanceof FakeError)) throw err;
      reply = {
        type: "response",
        id,
        seq: seqAtArrival,
        error: { code: err.code, message: err.message, status: err.status },
      };
    }
    if (connection.socket.readyState === 1) connection.socket.send(JSON.stringify(reply));
  }
}
