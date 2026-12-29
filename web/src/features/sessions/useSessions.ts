import type { FeedSession, RexState } from "@oriel/shared";
import { useEffect, useState } from "react";
import { checkSignIn, eventsProtocols, eventsUrl } from "../../lib/api";
import { EventsConnection, type EventsSocketFactory } from "./events-connection";

export type SessionsState =
  { status: "loading" } | { status: "ok"; sessions: FeedSession[] } | { status: "down"; message: string };

const UNREACHABLE = "Can't reach Oriel to list the sessions. Check that it is running.";
const REX_DOWN = "Rex is not connected; Oriel keeps trying.";

interface Heard {
  rex: RexState | null;
  sessions: FeedSession[] | null;
  /** The socket dropped and is opening again. */
  dropped: boolean;
  /** The socket stopped for good, and why. */
  stopped: string | null;
}

function toState({ rex, sessions, dropped, stopped }: Heard): SessionsState {
  if (stopped !== null) return { status: "down", message: stopped };
  if (dropped && sessions === null) return { status: "down", message: UNREACHABLE };
  if (rex === "rex-down" || rex === "incompatible") return { status: "down", message: REX_DOWN };
  if (sessions !== null) return { status: "ok", sessions };
  return { status: "loading" };
}

/**
 * Rex's sessions, each with its status and its windows, pushed over the events socket. While the socket is down and
 * opening again, the last list stays.
 */
export function useSessions(createSocket?: EventsSocketFactory): SessionsState {
  const [heard, setHeard] = useState<Heard>({ rex: null, sessions: null, dropped: false, stopped: null });
  useEffect(() => {
    const connection = new EventsConnection({
      url: eventsUrl(),
      protocols: eventsProtocols,
      createSocket,
      handlers: {
        rex: (rex) => setHeard((h) => ({ ...h, rex, dropped: false })),
        sessions: (sessions) => setHeard((h) => ({ ...h, sessions, dropped: false })),
        session: (session) =>
          setHeard((h) => ({
            ...h,
            sessions: h.sessions?.map((s) => (s.id === session.id ? session : s)) ?? null,
          })),
        dropped: (next) => {
          setHeard((h) => ({ ...h, dropped: true, stopped: "message" in next ? next.message : null }));
          // A socket refused for an ended sign-in looks like any other drop.
          void checkSignIn();
        },
      },
    });
    connection.start();
    return () => connection.stop();
  }, [createSocket]);
  return toState(heard);
}
