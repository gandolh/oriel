import { useEffect, useState } from "react";
import { getHealth } from "../../lib/api";

export type HealthState =
  | { status: "loading" }
  | { status: "ok"; version: string }
  | { status: "down"; message: string };

export function useHealth(): HealthState {
  const [state, setState] = useState<HealthState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal).then(
      (health) => setState({ status: "ok", version: health.version }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: "down", message: error instanceof Error ? error.message : "The server did not answer" });
      },
    );
    return () => controller.abort();
  }, []);
  return state;
}
