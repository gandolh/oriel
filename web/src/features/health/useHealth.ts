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
    let pending: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      const current = new AbortController();
      pending = current;
      const settle = (next: HealthState) => {
        if (current.signal.aborted) return;
        pending = undefined;
        setState(next);
        if (document.visibilityState !== "hidden") timer = setTimeout(check, POLL_MS);
      };
      getHealth(current.signal).then(
        (health) => settle({ status: "ok", version: health.version, rex: health.rex.state }),
        (error: unknown) => {
          const message = error instanceof Error && !(error instanceof TypeError) ? error.message : UNREACHABLE;
          settle({ status: "down", message });
        },
      );
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") clearTimeout(timer);
      else if (pending === undefined) check();
    };
    check();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      pending?.abort();
    };
  }, []);
  return state;
}
