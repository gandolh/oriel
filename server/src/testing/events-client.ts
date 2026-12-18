import {
  EVENTS_PATH,
  EVENTS_PROTOCOL,
  eventsServerMessageSchema,
  KEY_PROTOCOL_PREFIX,
  type EventsServerMessage,
  type SessionStatus,
} from "@oriel/shared";
import WebSocket from "ws";
import { OWNER_COOKIE, OWNER_KEY } from "./access.js";
import { TEST_HOST, TEST_ORIGIN } from "./buildTestApp.js";

export interface TestEvents {
  socket: WebSocket;
  messages: EventsServerMessage[];
  closed: Promise<{ code: number; reason: string }>;
  /** The list as the page would hold it: the last whole list with each session change since applied. */
  sessions(): SessionStatus[];
}

export interface EventsRequest {
  protocols?: string[];
  headers?: Record<string, string>;
}

export function openEvents(port: number, request: EventsRequest = {}): Promise<TestEvents> {
  const protocols = request.protocols ?? [EVENTS_PROTOCOL, `${KEY_PROTOCOL_PREFIX}${OWNER_KEY}`];
  const headers = request.headers ?? { host: TEST_HOST, origin: TEST_ORIGIN, cookie: OWNER_COOKIE };
  const socket = new WebSocket(`ws://127.0.0.1:${port}${EVENTS_PATH}`, protocols, {
    headers,
    perMessageDeflate: false,
  });
  const messages: EventsServerMessage[] = [];
  let list: SessionStatus[] = [];
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.on("close", (code, reason) => resolve({ code, reason: reason.toString("utf8") }));
  });
  socket.on("message", (data) => {
    const chunk = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
    const message = eventsServerMessageSchema.parse(JSON.parse(chunk.toString("utf8")));
    messages.push(message);
    if (message.type === "sessions") list = message.sessions;
    if (message.type === "session") list = list.map((s) => (s.id === message.session.id ? message.session : s));
  });
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve({ socket, messages, closed, sessions: () => list }));
    socket.once("unexpected-response", (_request, response) => {
      reject(new Error(`refused with ${response.statusCode}`));
      socket.terminate();
    });
    socket.once("error", reject);
  });
}
