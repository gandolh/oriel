// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { advance, resetAfterTest } from "./testing/helpers";

describe("App", () => {
  afterEach(resetAfterTest);

  it("leaves the shell for sign-in once Oriel answers after being unreachable", async () => {
    vi.useFakeTimers();
    let down = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (down) throw new TypeError("Failed to fetch");
        return path === "/api/session"
          ? Response.json({ signedIn: false })
          : Response.json({ ok: true, version: "1.0.0", rex: { state: "ready" } });
      }),
    );
    window.history.replaceState(null, "", "/");
    vi.resetModules();
    const { App } = await import("./App");
    render(<App />);
    await advance(0);
    expect(screen.getByText(/Oriel isn't answering/)).toBeDefined();
    down = false;
    await advance(5_000);
    expect(screen.getByText("npm run link").tagName).toBe("CODE");
  });

  it("tells the user a refused sign-in link didn't work and what to run", async () => {
    const fakeFetch = vi.fn(async (_path: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ code: "unauthorized", message: "no" }, { status: 401 })
        : Response.json({ signedIn: false }),
    );
    vi.stubGlobal("fetch", fakeFetch);
    window.history.replaceState(null, "", "/#code=stale");
    vi.resetModules();
    const { App } = await import("./App");
    render(<App />);
    expect(await screen.findByText(/This sign-in link didn't work/)).toBeDefined();
    expect(screen.getByText("npm run link").tagName).toBe("CODE");
    expect(fakeFetch).toHaveBeenCalledWith("/api/session", expect.objectContaining({ method: "POST" }));
  });
});
