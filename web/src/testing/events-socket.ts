import type { FeedSession } from "@oriel/shared";
import { act } from "@testing-library/react";

/** A stand-in for the events WebSocket: the test says what Oriel sends and when the socket drops. */
export class FakeEventsSocket {
  static opened: FakeEventsSocket[] = [];
  closedWith: number | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readonly url: string;
  readonly protocols: string[];

  constructor(url: string, protocols: string[]) {
    this.url = url;
    this.protocols = protocols;
  }

  static create = (url: string, protocols: string[]): FakeEventsSocket => {
    const socket = new FakeEventsSocket(url, protocols);
    FakeEventsSocket.opened.push(socket);
    return socket;
  };

  static latest(): FakeEventsSocket {
    const socket = FakeEventsSocket.opened.at(-1);
    if (!socket) throw new Error("no events socket was opened");
    return socket;
  }

  close(code?: number): void {
    this.closedWith = code ?? null;
  }

  send(message: unknown): void {
    act(() => this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(message) })));
  }

  drop(code = 1006): void {
    act(() => this.onclose?.(new CloseEvent("close", { code })));
  }
}

export function sessionStatus(id: string, extra: Partial<FeedSession> = {}): FeedSession {
  return {
    id,
    label: id,
    focusedTitle: "",
    state: "idle",
    kind: null,
    msg: null,
    progress: null,
    app: null,
    unseen: false,
    reporting: [],
    updatedAt: null,
    windows: [],
    ...extra,
  };
}
