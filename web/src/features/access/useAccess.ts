import { useEffect, useRef, useState } from "react";
import { exchangeCode, getSession, onUnauthorized } from "../../lib/api";
import { linkFromHash, type LinkInAddress } from "./link";

export type AccessState = "checking" | "signed-in" | "signed-out" | "link-refused" | "unreachable";

const RETRY_MS = 3_000;

let opening: Promise<AccessState> | undefined;

async function sessionState(link: LinkInAddress = null): Promise<AccessState> {
  try {
    const refused = link !== null && (link.kind === "old" || !(await exchangeCode(link.code)));
    if ((await getSession()).signedIn) return "signed-in";
    return refused ? "link-refused" : "signed-out";
  } catch {
    return "unreachable";
  }
}

function open(): Promise<AccessState> {
  const link = linkFromHash(window.location.hash);
  if (window.location.hash !== "") {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return sessionState(link);
}

export function useAccess(): AccessState {
  const [state, setState] = useState<AccessState>("checking");
  const shown = useRef(state);
  useEffect(() => {
    shown.current = state;
  });
  useEffect(() => {
    let live = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let retryOwed = false;
    const retryNow = () => start(sessionState());
    const follow = (attempt: Promise<AccessState>) => {
      void attempt.then((result) => {
        if (!live || attempt !== opening) return;
        setState(result);
        if (result !== "unreachable") return;
        retryOwed = true;
        if (document.visibilityState !== "hidden") retry = setTimeout(retryNow, RETRY_MS);
      });
    };
    const start = (attempt: Promise<AccessState>) => {
      clearTimeout(retry);
      retryOwed = false;
      opening = attempt;
      follow(attempt);
    };
    if (opening) follow(opening);
    else start(open());
    // Another tab may have signed in since: only a "yes" moves the sign-in screen, whatever else comes back.
    const lookAgain = () => {
      if (shown.current !== "signed-out" && shown.current !== "link-refused") return;
      void sessionState().then((result) => {
        if (live && result === "signed-in") setState(result);
      });
    };
    const onHashChange = () => {
      if (linkFromHash(window.location.hash) === null) return;
      start(open());
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") clearTimeout(retry);
      else if (retryOwed) retryNow();
      else lookAgain();
    };
    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", lookAgain);
    const stop = onUnauthorized(() => setState("signed-out"));
    return () => {
      live = false;
      clearTimeout(retry);
      stop();
      window.removeEventListener("focus", lookAgain);
      window.removeEventListener("hashchange", onHashChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);
  return state;
}
