import { useEffect, useState } from "react";
import type { HealthResponse } from "@oriel/shared";
import { getHealth } from "../../lib/api";

export type RexState = HealthResponse["rex"]["state"];

export type HealthState =
  { status: "loading" } | { status: "ok"; version: string; rex: RexState } | { status: "down"; message: string };

const UNREACHABLE = "Oriel isn't answering. Check that it is running, then reload the page.";

export function useHealth(): HealthState {
  const [state, setState] = useState<HealthState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal).then(
      (health) => setState({ status: "ok", version: health.version, rex: health.rex.state }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error && !(error instanceof TypeError) ? error.message : UNREACHABLE;
        setState({ status: "down", message });
      },
    );
    return () => controller.abort();
  }, []);
  return state;
}
