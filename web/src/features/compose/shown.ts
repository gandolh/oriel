import { useCallback, useState } from "react";

/** The box's off switch, the one thing about the box kept on the device. */
const KEY = "oriel.messageBox";

function readShown(): boolean {
  try {
    return localStorage.getItem(KEY) !== "hidden";
  } catch {
    return true;
  }
}

/** Whether the message box is shown, and the switch's setter, which keeps the choice in `localStorage`. */
export function useMessageBoxShown(): [boolean, (shown: boolean) => void] {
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
