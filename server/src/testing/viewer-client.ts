import {
  KEY_PROTOCOL_PREFIX,
  VIEWER_PROTOCOL,
  viewerServerMessageSchema,
  type ViewerServerMessage,
} from "@oriel/shared";
import WebSocket from "ws";
import { OWNER_COOKIE, OWNER_KEY } from "./access.js";
import { TEST_HOST, TEST_ORIGIN } from "./buildTestApp.js";

export interface TestViewer {
  socket: WebSocket;
  messages: ViewerServerMessage[];
  bytes: Buffer[];
  closed: Promise<{ code: number; reason: string }>;
  text(): string;
  /** The last snapshot's data and the output since, as one string: what a terminal would show. */
  screen(): string | null;
  send(message: unknown): void;
}

export interface ViewerRequest {
  protocols?: string[];
  headers?: Record<string, string>;
}

export function viewerPath(sessionId: string, blockId: string): string {
  return `/api/sessions/${encodeURIComponent(sessionId)}/blocks/${encodeURIComponent(blockId)}/view`;
}

export function openViewer(port: number, path: string, request: ViewerRequest = {}): Promise<TestViewer> {
  const protocols = request.protocols ?? [VIEWER_PROTOCOL, `${KEY_PROTOCOL_PREFIX}${OWNER_KEY}`];
  const headers = request.headers ?? { host: TEST_HOST, origin: TEST_ORIGIN, cookie: OWNER_COOKIE };
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, protocols, { headers, perMessageDeflate: false });
  const messages: ViewerServerMessage[] = [];
  const bytes: Buffer[] = [];
  let snapshot: string | null = null;
  let since: Buffer[] = [];
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
  });
  socket.on("message", (data, isBinary) => {
    const chunk = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
    if (isBinary) {
      bytes.push(chunk);
      since.push(chunk);
      return;
    }
    const message = viewerServerMessageSchema.parse(JSON.parse(chunk.toString("utf8")));
    messages.push(message);
    if (message.type === "snapshot") {
      snapshot = message.data;
      since = [];
    }
  });
  return new Promise((resolve, reject) => {
    socket.once("open", () =>
      resolve({
        socket,
        messages,
        bytes,
        closed,
        text: () => Buffer.concat(bytes).toString("utf8"),
        screen: () => (snapshot === null ? null : snapshot + Buffer.concat(since).toString("utf8")),
        send: (message) => socket.send(JSON.stringify(message)),
      }),
    );
    socket.once("unexpected-response", (_request, response) => {
      reject(new Error(`refused with ${response.statusCode}`));
      socket.terminate();
    });
    socket.once("error", reject);
  });
}
