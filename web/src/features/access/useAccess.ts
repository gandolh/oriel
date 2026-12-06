import { useEffect, useState } from "react";
import { exchangeToken, getSession, onUnauthorized } from "../../lib/api";
import { tokenFromHash } from "./token";

export type AccessState = "checking" | "signed-in" | "signed-out" | "unreachable";

let opening: Promise<AccessState> | undefined;

async function open(): Promise<AccessState> {
  const token = tokenFromHash(window.location.hash);
  if (window.location.hash !== "") {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  try {
    if (token !== null) await exchangeToken(token);
    return (await getSession()).signedIn ? "signed-in" : "signed-out";
  } catch {
    return "unreachable";
  }
}

export function useAccess(): AccessState {
  const [state, setState] = useState<AccessState>("checking");
  useEffect(() => {
    let live = true;
    opening ??= open();
    void opening.then((result) => {
      if (live) setState(result);
    });
    const stop = onUnauthorized(() => setState("signed-out"));
    return () => {
      live = false;
      stop();
    };
  }, []);
  return state;
}
