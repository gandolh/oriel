import type { SessionListItem } from "@oriel/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { listSessions } from "../../lib/api";

export type SessionsState =
  { status: "loading" } | { status: "ok"; sessions: SessionListItem[] } | { status: "down"; message: string };

const POLL_MS = 5_000;
const UNREACHABLE = "Can't reach Oriel to list the sessions. Check that it is running.";

export interface Sessions {
  state: SessionsState;
  refresh: () => void;
}

/** Rex's sessions, read every 5 seconds while the page is visible. */
export function useSessions(): Sessions {
  const [state, setState] = useState<SessionsState>({ status: "loading" });
  const check = useRef<() => void>(() => undefined);
  useEffect(() => {
    let pending: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      clearTimeout(timer);
      pending?.abort();
      const current = new AbortController();
      pending = current;
      const settle = (next: SessionsState) => {
        if (current.signal.aborted) return;
        pending = undefined;
        setState(next);
        if (document.visibilityState !== "hidden") timer = setTimeout(run, POLL_MS);
      };
      listSessions(current.signal).then(
        (sessions) => settle({ status: "ok", sessions }),
        (error: unknown) => {
          const message = error instanceof Error && !(error instanceof TypeError) ? error.message : UNREACHABLE;
          settle({ status: "down", message });
        },
      );
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") clearTimeout(timer);
      else run();
    };
    check.current = run;
    run();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      check.current = () => undefined;
      clearTimeout(timer);
      pending?.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
  const refresh = useCallback(() => check.current(), []);
  return { state, refresh };
}
