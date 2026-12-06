import { healthResponseSchema, type HealthResponse } from "@oriel/shared";

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const res = await fetch("/api/health", { signal });
  if (!res.ok) throw new Error(`The server answered ${res.status}`);
  return healthResponseSchema.parse(await res.json());
}
