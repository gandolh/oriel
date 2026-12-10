import { useCallback, useRef, useState } from "react";
import { attachSession } from "../../lib/api";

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

/** The session shown in the terminal: attached, then its active window's focused block. */
export function useOpenSession(): { state: OpenState; open: (sessionId: string) => void } {
  const [state, setState] = useState<OpenState>({ status: "none" });
  const latest = useRef(0);
  const open = useCallback((sessionId: string) => {
    latest.current += 1;
    const attempt = latest.current;
    setState({ status: "opening", sessionId });
    attachSession(sessionId).then(
      (session) => {
        if (attempt !== latest.current) return;
        if (session.blockId === null) setState({ status: "failed", sessionId, message: NO_BLOCK });
        else setState({ status: "open", block: { sessionId, label: session.label, blockId: session.blockId } });
      },
      (error: unknown) => {
        if (attempt !== latest.current) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({ status: "failed", sessionId, message });
      },
    );
  }, []);
  return { state, open };
}
