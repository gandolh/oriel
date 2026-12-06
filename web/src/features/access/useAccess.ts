import { useEffect, useState } from "react";
import { exchangeCode, getSession, onUnauthorized } from "../../lib/api";
import { linkFromHash } from "./link";

export type AccessState = "checking" | "signed-in" | "signed-out" | "link-refused" | "unreachable";

const RETRY_MS = 3_000;

let opening: Promise<AccessState> | undefined;

async function open(): Promise<AccessState> {
  const link = linkFromHash(window.location.hash);
  if (window.location.hash !== "") {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  try {
    const refused = link !== null && (link.kind === "old" || !(await exchangeCode(link.code)));
    if ((await getSession()).signedIn) return "signed-in";
    return refused ? "link-refused" : "signed-out";
  } catch {
    return "unreachable";
  }
}

async function recheck(): Promise<AccessState> {
  try {
    return (await getSession()).signedIn ? "signed-in" : "signed-out";
  } catch {
    return "unreachable";
  }
}

export function useAccess(): AccessState {
  const [state, setState] = useState<AccessState>("checking");
  useEffect(() => {
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const follow = (attempt: Promise<AccessState>) => {
      void attempt.then((result) => {
        if (!live || attempt !== opening) return;
        setState(result);
        if (result === "unreachable") retry = setTimeout(() => start(recheck()), RETRY_MS);
      });
    };
    const start = (attempt: Promise<AccessState>) => {
      clearTimeout(retry);
      opening = attempt;
      follow(attempt);
    };
    if (opening) follow(opening);
    else start(open());
    const onHashChange = () => {
      if (linkFromHash(window.location.hash) === null) return;
      start(open());
    };
    window.addEventListener("hashchange", onHashChange);
    const stop = onUnauthorized(() => setState("signed-out"));
    return () => {
      live = false;
      clearTimeout(retry);
      stop();
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);
  return state;
}
