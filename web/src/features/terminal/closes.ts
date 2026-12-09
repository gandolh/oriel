import { VIEWER_CLOSE } from "@oriel/shared";

export type CloseOutcome = { kind: "reconnect"; delayMs: number } | { kind: "stop"; message: string | null };

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 10_000];

const STOPS: Record<number, string | null> = {
  [VIEWER_CLOSE.pageClosed]: null,
  [VIEWER_CLOSE.blockClosed]: "This block closed.",
  [VIEWER_CLOSE.unreadable]: "Oriel couldn't read a message from this page. Reload the page.",
  [VIEWER_CLOSE.tooLarge]: "A message from this page was too large for Oriel. Reload the page.",
  [VIEWER_CLOSE.tooManyViewers]: "Too many pages are showing this block. Close some, then reload.",
};

/** What the page does after its viewer socket closed: `attempt` counts the closes since the last snapshot. */
export function afterClose(code: number, attempt: number): CloseOutcome {
  if (code in STOPS) return { kind: "stop", message: STOPS[code] ?? null };
  const delayMs = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)] ?? 10_000;
  return { kind: "reconnect", delayMs };
}
