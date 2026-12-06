import { useEffect, useState } from "react";
import type { HealthResponse } from "@oriel/shared";
import { getHealth } from "../../lib/api";

export type RexState = HealthResponse["rex"]["state"];

export type HealthState =
  { status: "loading" } | { status: "ok"; version: string; rex: RexState } | { status: "down"; message: string };

const UNREACHABLE = "Oriel isn't answering. Check that it is running, then reload the page.";
const POLL_MS = 10_000;

export function useHealth(): HealthState {
  const [state, setState] = useState<HealthState>({ status: "loading" });
  useEffect(() => {
    let controller: AbortController | undefined;
    const check = () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      getHealth(current.signal).then(
        (health) => {
          if (!current.signal.aborted) setState({ status: "ok", version: health.version, rex: health.rex.state });
        },
        (error: unknown) => {
          if (current.signal.aborted) return;
          const message = error instanceof Error && !(error instanceof TypeError) ? error.message : UNREACHABLE;
          setState({ status: "down", message });
        },
      );
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") check();
    };
    check();
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") check();
    }, POLL_MS);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      controller?.abort();
    };
  }, []);
  return state;
}
