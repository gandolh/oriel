import type { SessionStatus } from "@oriel/shared";

/** The most avatars on the strip at once. */
export const MAX_AVATARS = 12;

/** Lower comes first when there are more sessions than avatars: the ones that want the owner, then the busy ones. */
function urgency(session: SessionStatus): number {
  if (session.state === "blocked") return 0;
  if (session.state === "error") return 1;
  if (session.unseen) return 2;
  if (session.state === "working") return 3;
  return 4;
}

function updated(session: SessionStatus): number {
  const time = session.updatedAt === null ? Number.NaN : Date.parse(session.updatedAt);
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

/**
 * The sessions that get an avatar, in the feed's order. Past `MAX_AVATARS`, sessions that are blocked, in error,
 * done and unseen, or working come first, in that order, then the most recently updated.
 */
export function chooseAvatars(sessions: readonly SessionStatus[], max = MAX_AVATARS): SessionStatus[] {
  if (sessions.length <= max) return [...sessions];
  const chosen = new Set(
    [...sessions]
      .sort((a, b) => urgency(a) - urgency(b) || updated(b) - updated(a))
      .slice(0, max)
      .map((session) => session.id),
  );
  return sessions.filter((session) => chosen.has(session.id));
}
