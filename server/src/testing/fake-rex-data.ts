import { randomBytes } from "node:crypto";
import type { WebSocket } from "ws";
import { decodeClientHandshake, encodeReject, encodeWelcome } from "../lib/handshake.js";
import { encodeRex1 } from "../lib/rex1.js";

const CHUNK_BYTES = 65_536;
const SNAPSHOT_MARKER = Buffer.from("GHOSTSNP\x01 a snapshot the client never parses");

/** One block's stream on the fake Rex: its byte log, the connection serving it and the scripted refusals. */
export class FakeStream {
  readonly blockId: string;
  /** Every stream byte of the current stream, in order, whether or not a connection was there to take it. */
  log: Buffer[] = [];
  /** How many bytes of the log have been written to a connection. */
  sent = 0;
  nonce = 0n;
  snapshot: Buffer = SNAPSHOT_MARKER;
  size = { cols: 80, rows: 24 };
  theme: Record<string, unknown> | null = null;
  /** Bytes to send after the first resize on every fresh stream, before anything the test sends. */
  afterSnapshot: Buffer[] = [];
  chunkBytes = CHUNK_BYTES;
  hellos = 0;
  resumes: bigint[] = [];
  /** The next HELLO or RESUME is refused with this reason byte. */
  rejectNextHello: number | null = null;
  rejectNextResume: number | null = null;
  /** The close code the client sent when it closed the stream (1000 ends it). */
  clientClosedWith: number | null = null;
  ended = false;
  private socket: WebSocket | null = null;
  private token: Buffer | null = null;

  constructor(blockId: string) {
    this.blockId = blockId;
  }

  get connected(): boolean {
    return this.socket !== null;
  }

  /** Appends program output; it reaches the client at once when a connection is up. */
  send(data: Buffer | string): void {
    const buffer = typeof data === "string" ? Buffer.from(data, "utf8") : data;
    for (let at = 0; at < buffer.length; at += this.chunkBytes)
      this.log.push(buffer.subarray(at, at + this.chunkBytes));
    this.flush();
  }

  sendMessage(message: Record<string, unknown>): void {
    this.send(encodeRex1(this.nonce, message));
  }

  sendResize(cols: number, rows: number): void {
    this.size = { cols, rows };
    this.sendMessage({ type: "resize", cols, rows, cell_width_px: 0, cell_height_px: 0, owner: null });
  }

  /** Cuts the connection with no close frame; the stream waits for a resume. */
  drop(): void {
    const socket = this.socket;
    this.socket = null;
    socket?.terminate();
  }

  closeWith(code: number, reason: string): void {
    const socket = this.socket;
    this.socket = null;
    socket?.close(code, reason);
  }

  /** Forgets the token, so a RESUME is refused with 0x01. */
  forgetToken(): void {
    this.token = null;
  }

  private flush(): void {
    const socket = this.socket;
    if (!socket) return;
    let offset = 0;
    for (const part of this.log) {
      if (offset >= this.sent) socket.send(part);
      offset += part.length;
    }
    this.sent = offset;
  }

  attach(socket: WebSocket, hello: boolean): void {
    this.replaceSocket(socket);
    if (hello) {
      this.nonce = BigInt(`0x${randomBytes(7).toString("hex")}`) + 1n;
      this.log = [];
      this.sent = 0;
      this.ended = false;
      this.clientClosedWith = null;
    }
    this.token = randomBytes(16);
    socket.send(encodeWelcome({ token: this.token, resumeWindowMs: 60_000, nonce: this.nonce }));
    if (hello) {
      this.log.push(
        this.snapshot,
        encodeRex1(this.nonce, { type: "resize", ...this.size, cell_width_px: 0, cell_height_px: 0, owner: null }),
      );
      if (this.theme) this.log.push(encodeRex1(this.nonce, { type: "theme", ...this.theme }));
      this.log.push(...this.afterSnapshot);
    }
    this.flush();
  }

  ownsToken(token: Buffer): boolean {
    return this.token !== null && token.equals(this.token);
  }

  checkResume(token: Buffer, count: bigint): number | null {
    if (!this.ownsToken(token) || this.ended) return 0x01;
    const sent = BigInt(this.sent);
    if (count < sent) return 0x03;
    if (count > sent) return 0x05;
    return null;
  }

  private replaceSocket(socket: WebSocket): void {
    const old = this.socket;
    this.socket = socket;
    if (old && old !== socket) {
      old.removeAllListeners("close");
      old.terminate();
    }
    socket.on("close", (code) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (code === 1000) {
        this.clientClosedWith = 1000;
        this.ended = true;
        this.token = null;
      } else {
        this.clientClosedWith = code;
      }
    });
  }
}

/** The data side of the fake Rex: tickets, HELLO and RESUME checks, WELCOME and REJECT, and the streams. */
export class FakeData {
  private readonly streams = new Map<string, FakeStream>();
  private readonly tickets = new Map<string, string>();
  private readonly sockets = new Set<WebSocket>();
  ticketsIssued = 0;

  stream(blockId: string): FakeStream {
    let stream = this.streams.get(blockId);
    if (!stream) {
      stream = new FakeStream(blockId);
      this.streams.set(blockId, stream);
    }
    return stream;
  }

  issueTicket(blockId: string): string {
    const ticket = randomBytes(16).toString("base64url");
    this.tickets.set(ticket, blockId);
    this.ticketsIssued += 1;
    return ticket;
  }

  terminateAll(): void {
    for (const socket of this.sockets) socket.terminate();
  }

  accept(socket: WebSocket): void {
    this.sockets.add(socket);
    socket.on("close", () => this.sockets.delete(socket));
    socket.once("message", (data) => {
      const message = Buffer.isBuffer(data) ? data : Buffer.concat(Array.isArray(data) ? data : [Buffer.from(data)]);
      this.handshake(socket, message);
    });
  }

  private reject(socket: WebSocket, reason: number): void {
    socket.send(encodeReject(reason));
    socket.close(reason === 0x01 || reason === 0x03 || reason === 0x05 ? 1008 : 1013, "data handshake rejected");
  }

  private handshake(socket: WebSocket, message: Buffer): void {
    const decoded = decodeClientHandshake(message);
    if (decoded.kind === "hello") {
      const blockId = this.tickets.get(decoded.ticket);
      if (blockId === undefined) return this.reject(socket, 0x01);
      this.tickets.delete(decoded.ticket);
      const stream = this.stream(blockId);
      stream.hellos += 1;
      if (stream.rejectNextHello !== null) {
        const reason = stream.rejectNextHello;
        stream.rejectNextHello = null;
        return this.reject(socket, reason);
      }
      if (stream.connected) return this.reject(socket, 0x02);
      stream.attach(socket, true);
      return;
    }
    if (decoded.kind === "resume") {
      for (const stream of this.streams.values()) {
        if (stream.ownsToken(decoded.token)) {
          stream.resumes.push(decoded.bytesUsed);
          if (stream.rejectNextResume !== null) {
            const reason = stream.rejectNextResume;
            stream.rejectNextResume = null;
            return this.reject(socket, reason);
          }
          const refusal = stream.checkResume(decoded.token, decoded.bytesUsed);
          if (refusal !== null) return this.reject(socket, refusal);
          stream.attach(socket, false);
          return;
        }
      }
      return this.reject(socket, 0x01);
    }
    this.reject(socket, 0x05);
  }
}
