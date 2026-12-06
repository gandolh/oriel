// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("App", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("tells the user a refused sign-in link didn't work and what to run", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Response.json({ code: "unauthorized", message: "no" }, { status: 401 })
          : Response.json({ signedIn: false }),
      ),
    );
    window.history.replaceState(null, "", "/#token=stale");
    vi.resetModules();
    const { App } = await import("./App");
    render(<App />);
    expect(await screen.findByText(/This sign-in link didn't work/)).toBeDefined();
    expect(screen.getByText("npm run link").tagName).toBe("CODE");
  });
});
