import { cn } from "../../lib/cn";
import type { HealthState, RexState } from "./useHealth";

function rexLine(version: string, rex: RexState): string {
  switch (rex) {
    case "ready":
      return `Oriel is up (version ${version}) and Rex is ready.`;
    case "connecting":
      return `Oriel is up (version ${version}) and is connecting to Rex…`;
    case "rex-down":
      return `Oriel is up (version ${version}), but Rex isn't answering. Start Rex, then reload the page.`;
    case "incompatible":
      return `Oriel is up (version ${version}), but this Rex is too old or too new for it. Update Rex or Oriel.`;
  }
}

function dotClass(state: HealthState): string | false {
  if (state.status === "down") return "bg-danger";
  if (state.status !== "ok") return false;
  if (state.rex === "ready") return "bg-ok";
  return state.rex === "connecting" ? false : "bg-danger";
}

export function HealthStatus({ state }: { state: HealthState }) {
  return (
    <p role="status" className="m-0 flex items-center gap-3">
      <span
        aria-hidden="true"
        className={cn("mt-1.5 size-3 shrink-0 self-start rounded-full bg-outline", dotClass(state))}
      />
      {state.status === "loading" && <span className="text-ink-muted">Checking the server…</span>}
      {state.status === "ok" && <span>{rexLine(state.version, state.rex)}</span>}
      {state.status === "down" && <span>{state.message}</span>}
    </p>
  );
}
