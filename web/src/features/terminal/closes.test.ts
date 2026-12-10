import { VIEWER_CLOSE } from "@oriel/shared";
import { describe, expect, it } from "vitest";
import { afterClose } from "./closes";

describe("afterClose", () => {
  it("opens again after a drop, waiting 1, 2, 4, then 10 seconds", () => {
    const delays = [0, 1, 2, 3, 4, 9].map((attempt) => afterClose(1006, attempt));
    expect(delays.map((outcome) => (outcome.kind === "reconnect" ? outcome.delayMs : null))).toEqual([
      1000, 2000, 4000, 10000, 10000, 10000,
    ]);
  });

  it("opens again when Oriel restarts or the block's stream failed", () => {
    expect(afterClose(VIEWER_CLOSE.shuttingDown, 0).kind).toBe("reconnect");
    expect(afterClose(VIEWER_CLOSE.streamFailed, 0).kind).toBe("reconnect");
  });

  it("stops, saying why, when the block closed or the page is at fault", () => {
    expect(afterClose(VIEWER_CLOSE.blockClosed, 0)).toEqual({ kind: "stop", message: "This block closed." });
    for (const code of [VIEWER_CLOSE.unreadable, VIEWER_CLOSE.tooLarge, VIEWER_CLOSE.tooManyViewers]) {
      const outcome = afterClose(code, 0);
      expect(outcome.kind).toBe("stop");
      expect(outcome.kind === "stop" && outcome.message).toBeTruthy();
    }
  });

  it("stops quietly after the page closed the socket itself", () => {
    expect(afterClose(VIEWER_CLOSE.pageClosed, 0)).toEqual({ kind: "stop", message: null });
  });
});
