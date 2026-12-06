import { healthResponseSchema, sessionResponseSchema, type HealthResponse, type SessionResponse } from "@oriel/shared";

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();

export function onUnauthorized(listener: Listener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(path, init);
  if (res.status === 401) for (const listener of unauthorizedListeners) listener();
  return res;
}

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await apiFetch("/api/health", { signal });
  if (!res.ok) throw new Error(`The server answered ${res.status}`);
  return healthResponseSchema.parse(await res.json());
}

export async function exchangeToken(token: string): Promise<boolean> {
  const res = await fetch("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  return res.status === 204;
}

export async function getSession(): Promise<SessionResponse> {
  const res = await fetch("/api/session");
  if (!res.ok) throw new Error(`The server answered ${res.status}`);
  return sessionResponseSchema.parse(await res.json());
}
