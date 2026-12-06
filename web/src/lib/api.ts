import {
  healthResponseSchema,
  sessionKeySchema,
  sessionResponseSchema,
  type HealthResponse,
  type SessionResponse,
} from "@oriel/shared";

const KEY_STORAGE = "oriel.key";
const KEY_HEADER = "X-Oriel-Key";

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

export async function signOut(): Promise<void> {
  await apiFetch("/api/session", { method: "DELETE" });
  forgetKey();
}
