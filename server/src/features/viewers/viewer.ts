import type { ViewerServerMessage } from "@oriel/shared";

export interface ViewerSocket {
  send(data: string | Buffer, callback: (err?: Error) => void): void;
  close(code: number, reason: string): void;
}

export type ViewerPhase = "joining" | "live" | "behind";

export class Viewer {
  phase: ViewerPhase = "joining";
  epoch = -1;
  position = 0;
  allowance = 0;
  /** The last focus this page said and the queue took. */
  focused = false;
  private queued = 0;
  private closed = false;
  private readonly socket: ViewerSocket;
  private readonly onDrained: (viewer: Viewer) => void;

  constructor(socket: ViewerSocket, onDrained: (viewer: Viewer) => void) {
    this.socket = socket;
    this.onDrained = onDrained;
  }

  queuedBytes(): number {
    return this.queued;
  }

  isClosed(): boolean {
    return this.closed;
  }

  sendMessage(message: ViewerServerMessage): number {
    const text = JSON.stringify(message);
    const bytes = Buffer.byteLength(text);
    this.send(text, bytes);
    return bytes;
  }

  sendBytes(data: Buffer): void {
    if (data.length > 0) this.send(data, data.length);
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

  private send(data: string | Buffer, bytes: number): void {
    if (this.closed) return;
    this.queued += bytes;
    try {
      this.socket.send(data, () => {
        this.queued -= bytes;
        if (this.queued === 0 && this.phase === "behind" && !this.closed) this.onDrained(this);
      });
    } catch {
      this.queued -= bytes;
    }
  }
}
