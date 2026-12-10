import { viewerServerMessageSchema, type ViewerServerMessage } from "@oriel/shared";

type MessageListener = (data: Buffer, isBinary: boolean) => void;

export class FakeViewerSocket {
  readonly frames: Array<string | Buffer> = [];
  closedWith: { code: number; reason: string } | null = null;
  holding = false;
  private held: Array<() => void> = [];
  private readonly messageListeners: MessageListener[] = [];
  private readonly closeListeners: Array<() => void> = [];

  send(data: string | Buffer, callback: (err?: Error) => void): void {
    this.frames.push(data);
    if (this.holding) this.held.push(() => callback());
    else queueMicrotask(() => callback());
  }

  close(code: number, reason: string): void {
    if (this.closedWith) return;
    this.closedWith = { code, reason };
    queueMicrotask(() => {
      for (const listener of this.closeListeners) listener();
    });
  }

  on(event: "message" | "close", listener: MessageListener | (() => void)): void {
    if (event === "message") this.messageListeners.push(listener);
    else this.closeListeners.push(listener as () => void);
  }

  receive(message: unknown, isBinary = false): void {
    const data = Buffer.from(typeof message === "string" ? message : JSON.stringify(message));
    for (const listener of this.messageListeners) listener(data, isBinary);
  }

  drain(): void {
    const held = this.held;
    this.held = [];
    for (const callback of held) callback();
  }

  messages(): ViewerServerMessage[] {
    return this.frames
      .filter((frame): frame is string => typeof frame === "string")
      .map((frame) => viewerServerMessageSchema.parse(JSON.parse(frame)));
  }

  ofType<T extends ViewerServerMessage["type"]>(type: T): Array<Extract<ViewerServerMessage, { type: T }>> {
    return this.messages().filter((m): m is Extract<ViewerServerMessage, { type: T }> => m.type === type);
  }

  bytesAfterLastSnapshot(): Buffer {
    let start = -1;
    this.frames.forEach((frame, index) => {
      if (typeof frame === "string" && frame.startsWith('{"type":"snapshot"')) start = index;
    });
    const after = this.frames.slice(start + 1).filter((frame): frame is Buffer => typeof frame !== "string");
    return Buffer.concat(after);
  }
}
