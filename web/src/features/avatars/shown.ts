import { useCallback, useState } from "react";

/** The avatars' off switch, kept on the device. */
const KEY = "oriel.avatars";

function readShown(): boolean {
  try {
    return localStorage.getItem(KEY) !== "hidden";
  } catch {
    return true;
  }
}

/** Whether the avatars and their strip are shown, and the switch's setter, which keeps the choice. */
export function useAvatarsShown(): [boolean, (shown: boolean) => void] {
  const [shown, setShownState] = useState(readShown);
  const setShown = useCallback((next: boolean) => {
    setShownState(next);
    try {
      localStorage.setItem(KEY, next ? "shown" : "hidden");
    } catch {
      // A browser that keeps nothing still switches for this visit.
    }
  }, []);
  return [shown, setShown];
}
