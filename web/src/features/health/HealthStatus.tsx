import { cn } from "../../lib/cn";
import type { HealthState } from "./useHealth";

export function HealthStatus({ state }: { state: HealthState }) {
  return (
    <p role="status" className="m-0 flex items-center gap-3">
      <span
        aria-hidden="true"
        className={cn(
          "size-3 rounded-full bg-outline",
          state.status === "ok" && "bg-ok",
          state.status === "down" && "bg-danger",
        )}
      />
      {state.status === "loading" && <span className="text-ink-muted">Checking the server</span>}
      {state.status === "ok" && <span>Server is up, version {state.version}</span>}
      {state.status === "down" && <span>Server is down: {state.message}</span>}
    </p>
  );
}
