import { useCallback, useEffect, useRef, useState } from "react";
import { attachSession, markSeen } from "../../lib/api";
import type { SessionsState } from "./useSessions";

interface OpenBlock {
  sessionId: string;
  label: string;
  blockId: string;
}

export type OpenState =
  | { status: "none" }
  | { status: "opening"; sessionId: string }
  | { status: "open"; block: OpenBlock }
  | { status: "failed"; sessionId: string; message: string };

const NO_BLOCK = "This session has no block to show.";

function looking(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

/** Names the finish a session shows as unseen, so one finish is said seen once; null when it shows none. */
function unseenFinish(sessions: SessionsState, sessionId: string | null): string | null {
  if (sessionId === null || sessions.status !== "ok") return null;
  const session = sessions.sessions.find((s) => s.id === sessionId);
  return session?.unseen ? `${session.id}@${session.updatedAt ?? ""}` : null;
}

/**
 * The session shown in the terminal: attached, then its active window's focused block. Opening it tells Oriel the
 * owner has seen it, and so does a finish while it is open, at once when the page is in front, otherwise when the
 * page comes back to the front.
 */
export function useOpenSession(sessions: SessionsState): {
  state: OpenState;
  open: (sessionId: string) => void;
  /**
   * Attaches the open session again and leaves the page as it is unless its focus is on another block. `onNoBlock`
   * gets the sentence to show when the session has none.
   */
  reattach: (sessionId: string, onSameBlock: () => void, onNoBlock?: (message: string) => void) => void;
} {
  const [state, setState] = useState<OpenState>({ status: "none" });
  const latest = useRef(0);
  const listed = useRef(sessions);
  const said = useRef<string | null>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    listed.current = sessions;
    shown.current = state.status === "open" ? state.block.blockId : null;
  });

  const saySeen = useCallback((sessionId: string, finish: string | null) => {
    if (finish !== null && said.current === finish) return;
    said.current = finish;
    markSeen(sessionId).catch(() => {
      if (said.current === finish) said.current = null;
    });
  }, []);

  const open = useCallback(
    (sessionId: string) => {
      latest.current += 1;
      const attempt = latest.current;
      setState({ status: "opening", sessionId });
      attachSession(sessionId).then(
        (session) => {
          if (attempt !== latest.current) return;
          if (session.blockId === null) {
            setState({ status: "failed", sessionId, message: NO_BLOCK });
            return;
          }
          setState({ status: "open", block: { sessionId, label: session.label, blockId: session.blockId } });
          saySeen(sessionId, unseenFinish(listed.current, sessionId));
        },
        (error: unknown) => {
          if (attempt !== latest.current) return;
          const message = error instanceof Error ? error.message : String(error);
          setState({ status: "failed", sessionId, message });
        },
      );
    },
    [saySeen],
  );

  const reattach = useCallback(
    (sessionId: string, onSameBlock: () => void, onNoBlock?: (message: string) => void) => {
      latest.current += 1;
      const attempt = latest.current;
      attachSession(sessionId).then(
        ({ label, blockId }) => {
          if (attempt !== latest.current) return;
          if (blockId === null) {
            onNoBlock?.(NO_BLOCK);
            return;
          }
          setState({ status: "open", block: { sessionId, label, blockId } });
          saySeen(sessionId, unseenFinish(listed.current, sessionId));
          if (shown.current === blockId) onSameBlock();
        },
        // The terminal on the page is still the session's, so a refused attach has nothing to say.
        () => undefined,
      );
    },
    [saySeen],
  );

  const openId = state.status === "open" ? state.block.sessionId : null;
  const finish = unseenFinish(sessions, openId);
  useEffect(() => {
    if (openId === null || finish === null) return;
    const look = () => {
      if (looking()) saySeen(openId, finish);
    };
    look();
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [openId, finish, saySeen]);

  return { state, open, reattach };
}
