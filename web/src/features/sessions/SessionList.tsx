import type { SessionListItem } from "@oriel/shared";
import { Button } from "../../components/ui/Button";

export interface SessionListProps {
  state: { status: "loading" } | { status: "ok"; sessions: SessionListItem[] } | { status: "down"; message: string };
  openId: string | null;
  onOpen: (sessionId: string) => void;
}

function Entries({ sessions, openId, onOpen }: { sessions: SessionListItem[] } & Omit<SessionListProps, "state">) {
  if (sessions.length === 0) return <p className="m-0 text-small text-ink-muted">No sessions yet. Make one below.</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {sessions.map((session) => (
        <li key={session.id}>
          <Button
            look="quiet"
            aria-label={`Open ${session.label}`}
            data-session-entry
            aria-current={session.id === openId}
            onClick={() => onOpen(session.id)}
            className="w-full"
          >
            <span className="truncate">{session.label}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Rex's sessions by label; the one on screen is marked. */
export function SessionList({ state, openId, onOpen }: SessionListProps) {
  return (
    <nav aria-labelledby="sessions-heading" className="flex flex-col gap-2">
      <h2 id="sessions-heading" className="m-0 text-small font-semibold text-ink-muted">
        Sessions
      </h2>
      {state.status === "loading" && <p className="m-0 text-small text-ink-muted">Reading Rex's sessions…</p>}
      {state.status === "down" && (
        <p role="alert" className="m-0 text-small text-danger">
          {state.message}
        </p>
      )}
      {state.status === "ok" && <Entries sessions={state.sessions} openId={openId} onOpen={onOpen} />}
    </nav>
  );
}
