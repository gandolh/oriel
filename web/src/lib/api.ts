import {
  attachedSessionSchema,
  createdSessionSchema,
  errorBodySchema,
  EVENTS_PATH,
  EVENTS_PROTOCOL,
  healthResponseSchema,
  KEY_HEADER,
  KEY_PROTOCOL_PREFIX,
  sessionKeySchema,
  sessionResponseSchema,
  sessionStatusSchema,
  VIEWER_PROTOCOL,
  type AttachedSession,
  type CreatedSession,
  type HealthResponse,
  type SessionResponse,
  type SessionStatus,
} from "@oriel/shared";

const KEY_STORAGE = "oriel.key";

function storedKey(): string | null {
  try {
    return window.localStorage.getItem(KEY_STORAGE);
  } catch {
    return null;
  }
}

function keyHeaders(headers?: HeadersInit): Headers {
  const merged = new Headers(headers);
  const key = storedKey();
  if (key !== null) merged.set(KEY_HEADER, key);
  return merged;
}

function forgetKey(): void {
  try {
    window.localStorage.removeItem(KEY_STORAGE);
  } catch {
    return;
  }
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

export function onUnauthorized(listener: Listener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(path, { ...init, headers: keyHeaders(init?.headers) });
  if (res.status === 401) for (const listener of unauthorizedListeners) listener();
  return res;
}

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await apiFetch("/api/health", { signal });
  if (!res.ok)
    throw new Error(
      `Oriel answered with an error (${res.status}). Reload the page; if it keeps failing, restart Oriel.`,
    );
  const parsed = healthResponseSchema.safeParse(await res.json());
  if (!parsed.success) throw new Error("Oriel's answer doesn't match this page. Reload to get the current page.");
  return parsed.data;
}

export async function exchangeCode(code: string): Promise<boolean> {
  const res = await fetch("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (res.status !== 200) return false;
  try {
    window.localStorage.setItem(KEY_STORAGE, sessionKeySchema.parse(await res.json()).key);
    return true;
  } catch {
    return false;
  }
}

export async function getSession(): Promise<SessionResponse> {
  const res = await apiFetch("/api/session");
  if (!res.ok) throw new Error(`The server answered ${res.status}`);
  return sessionResponseSchema.parse(await res.json());
}

/** Asks whether the sign-in still holds: a "no" reaches the same listeners as a 401, and no answer says nothing. */
export async function checkSignIn(): Promise<void> {
  try {
    if (!(await getSession()).signedIn) for (const listener of unauthorizedListeners) listener();
  } catch {
    return;
  }
}

export async function signOut(): Promise<void> {
  await apiFetch("/api/session", { method: "DELETE" });
  forgetKey();
}

const STALE_PAGE = "Oriel's answer doesn't match this page. Reload to get the current page.";

/** The error Oriel answered with, in its own words when it sent them. */
async function answeredError(res: Response): Promise<Error> {
  try {
    const body = errorBodySchema.safeParse(await res.json());
    if (body.success) return new Error(body.data.message);
  } catch {
    // Not JSON: fall through to the status.
  }
  return new Error(
    `Oriel answered with an error (${res.status}). Reload the page; if it keeps failing, restart Oriel.`,
  );
}

interface Parser<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

async function readAnswer<T>(res: Response, schema: Parser<T>): Promise<T> {
  if (!res.ok) throw await answeredError(res);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) throw new Error(STALE_PAGE);
  return parsed.data;
}

function postJson(path: string, body?: unknown): Promise<Response> {
  return apiFetch(path, {
    method: "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Makes a session with one shell. The same `idempotencyKey` again answers the same session. */
export async function createSession(label: string, idempotencyKey: string): Promise<CreatedSession> {
  const body = label === "" ? { idempotencyKey } : { label, idempotencyKey };
  return readAnswer(await postJson("/api/sessions", body), createdSessionSchema);
}

export async function attachSession(sessionId: string): Promise<AttachedSession> {
  return readAnswer(await postJson(`/api/sessions/${encodeURIComponent(sessionId)}/attach`), attachedSessionSchema);
}

/** Tells Oriel the owner has looked at the session, so a finish stops showing as unseen. */
export async function markSeen(sessionId: string): Promise<SessionStatus> {
  return readAnswer(await postJson(`/api/sessions/${encodeURIComponent(sessionId)}/seen`), sessionStatusSchema);
}

function socketUrl(path: string): string {
  const url = new URL(path, window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

/** A socket's protocol, then the stored key the way a WebSocket can carry it. */
function socketProtocols(protocol: string): string[] {
  const key = storedKey();
  return key === null ? [protocol] : [protocol, `${KEY_PROTOCOL_PREFIX}${key}`];
}

export function viewerUrl(sessionId: string, blockId: string): string {
  return socketUrl(`/api/sessions/${encodeURIComponent(sessionId)}/blocks/${encodeURIComponent(blockId)}/view`);
}

export function viewerProtocols(): string[] {
  return socketProtocols(VIEWER_PROTOCOL);
}

export function eventsUrl(): string {
  return socketUrl(EVENTS_PATH);
}

export function eventsProtocols(): string[] {
  return socketProtocols(EVENTS_PROTOCOL);
}
