// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GOOD = "good-token";
let signedIn: boolean;
let posted: string[];

function fakeServer() {
  return vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/session" && init?.method === "POST") {
      const { token } = JSON.parse(String(init.body)) as { token: string };
      posted.push(token);
      if (token !== GOOD) return Response.json({ code: "unauthorized", message: "no" }, { status: 401 });
      signedIn = true;
      return new Response(null, { status: 204 });
    }
    if (path === "/api/session") return Response.json({ signedIn });
    return Response.json({ code: "not_found", message: path }, { status: 404 });
  });
}

async function load(hash = "") {
  window.history.replaceState(null, "", `/${hash}`);
  vi.resetModules();
  const { useAccess } = await import("./useAccess");
  return renderHook(() => useAccess());
}

describe("useAccess", () => {
  beforeEach(() => {
    signedIn = false;
    posted = [];
    vi.stubGlobal("fetch", fakeServer());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("signs in with a link pasted into the open tab, and drops the token from the address", async () => {
    const { result } = await load();
    await waitFor(() => expect(result.current).toBe("signed-out"));
    window.location.hash = `#token=${GOOD}`;
    await waitFor(() => expect(result.current).toBe("signed-in"));
    expect(posted).toEqual([GOOD]);
    expect(window.location.hash).toBe("");
    expect(window.location.href).not.toContain(GOOD);
  });

  it("ignores a fragment with no token", async () => {
    const { result } = await load();
    await waitFor(() => expect(result.current).toBe("signed-out"));
    window.location.hash = "#somewhere";
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(posted).toEqual([]);
    expect(result.current).toBe("signed-out");
  });

  it("says a refused link was refused, apart from having no link", async () => {
    const { result } = await load("#token=stale");
    await waitFor(() => expect(result.current).toBe("link-refused"));
    expect(posted).toEqual(["stale"]);
    expect(window.location.hash).toBe("");
  });

  it("keeps a signed-in tab signed in when an old link is opened", async () => {
    signedIn = true;
    const { result } = await load("#token=stale");
    await waitFor(() => expect(result.current).toBe("signed-in"));
  });
});
