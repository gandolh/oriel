import type { BlockedKind, SessionStatus } from "@oriel/shared";
import type { MARKS } from "./sprites.generated";

export type MarkName = keyof typeof MARKS;

/** What an avatar is doing because of its session's status. */
export type Mood = "wander" | "sleep" | "work" | "blocked" | "done" | "error";

/** An idle avatar sits down and sleeps once its session has gone this long without a change. */
export const SLEEP_AFTER_MS = 10 * 60_000;

/** `quietMs` is how long the page has seen no change in the session's status. */
export function moodOf(status: SessionStatus, quietMs: number): Mood {
  if (status.state === "blocked") return "blocked";
  if (status.unseen) return status.state === "error" ? "error" : "done";
  if (status.state === "working") return "work";
  return quietMs >= SLEEP_AFTER_MS ? "sleep" : "wander";
}

/** What changes the avatar's mood or its tooltip; a change of it restarts the 10 minutes before sleep. */
export function statusSignature(status: SessionStatus): string {
  return JSON.stringify([status.state, status.kind, status.msg, status.unseen, status.updatedAt]);
}

const BLOCKED_MARKS: Record<BlockedKind, MarkName> = { permission: "alert", question: "ask", auth: "key" };

/** `!` for permission, `?` for a question, a key for a password, `!` when the kind is unknown. */
export function blockedMark(kind: BlockedKind | null): MarkName {
  return kind === null ? "alert" : BLOCKED_MARKS[kind];
}

const MAX_LINE = 48;

function shorten(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
}

/** The tooltip's lines: the label, the focused terminal's title, and the state with its message, plain text. */
export function tooltipLines(status: SessionStatus): string[] {
  const state = status.msg
    ? `${status.state} · ${status.msg}`
    : status.unseen
      ? `${status.state} · unseen`
      : status.state;
  return [status.label, status.focusedTitle, state].filter((line) => line.trim() !== "").map(shorten);
}
