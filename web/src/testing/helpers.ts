import { act, cleanup } from "@testing-library/react";
import { vi } from "vitest";

export async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

export function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

export function resetAfterTest(): void {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
}
