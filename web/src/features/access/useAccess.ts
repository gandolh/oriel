import { useEffect, useState } from "react";
import { exchangeToken, getSession, onUnauthorized } from "../../lib/api";
import { tokenFromHash } from "./token";

export type AccessState = "checking" | "signed-in" | "signed-out" | "link-refused" | "unreachable";

let opening: Promise<AccessState> | undefined;

async function open(): Promise<AccessState> {
  const token = tokenFromHash(window.location.hash);
  if (window.location.hash !== "") {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  try {
    const refused = token !== null && !(await exchangeToken(token));
    if ((await getSession()).signedIn) return "signed-in";
    return refused ? "link-refused" : "signed-out";
  } catch {
    return "unreachable";
  }
}

export function useAccess(): AccessState {
  const [state, setState] = useState<AccessState>("checking");
  useEffect(() => {
    let live = true;
    const follow = (attempt: Promise<AccessState>) => {
      void attempt.then((result) => {
        if (live && attempt === opening) setState(result);
      });
    };
    opening ??= open();
    follow(opening);
    const onHashChange = () => {
      if (tokenFromHash(window.location.hash) === null) return;
      opening = open();
      follow(opening);
    };
    window.addEventListener("hashchange", onHashChange);
    const stop = onUnauthorized(() => setState("signed-out"));
    return () => {
      live = false;
      stop();
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);
  return state;
}
