import { afterEach, expect, it, vi } from "vitest";
import { waitFor } from "./waitFor.js";

afterEach(() => {
  vi.restoreAllMocks();
});

it("keeps its deadline when the wall clock jumps forward, as WSL's does every half minute", async () => {
  const wall = Date.now();
  const started = performance.now();
  let reads = 0;
  vi.spyOn(Date, "now").mockImplementation(() => {
    reads += 1;
    return wall + (performance.now() - started) + (reads > 1 ? 3_842 : 0);
  });
  let ready = false;
  setTimeout(() => {
    ready = true;
  }, 50);
  await expect(waitFor(() => ready, "a check that turns true after 50 ms", 1000)).resolves.toBeUndefined();
});
