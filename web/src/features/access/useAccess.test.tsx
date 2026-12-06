// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const GOOD = "good.code";
let signedIn: boolean;
let posted: string[];
let keysSent: (string | null)[];

function fakeServer() {
  return vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/session" && init?.method === "POST") {
      const { code } = JSON.parse(String(init.body)) as { code: string };
      posted.push(code);
      if (code !== GOOD) return Response.json({ code: "unauthorized", message: "no" }, { status: 401 });
      signedIn = true;
      return Response.json({ key: "the-key" });
    }
    if (path === "/api/session") {
      const sent = new Headers(init?.headers).get("x-oriel-key");
      keysSent.push(sent);
      return Response.json({ signedIn: signedIn && sent === "the-key" });
    }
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
    keysSent = [];
    window.localStorage.clear();
    vi.stubGlobal("fetch", fakeServer());
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("signs in with a link pasted into the open tab, and keeps the key and drops the code from the address", async () => {
    const { result } = await load();
    await waitFor(() => expect(result.current).toBe("signed-out"));
    window.location.hash = `#code=${GOOD}`;
    await waitFor(() => expect(result.current).toBe("signed-in"));
    expect(posted).toEqual([GOOD]);
    expect(window.location.hash).toBe("");
    expect(window.location.href).not.toContain(GOOD);
    expect(window.localStorage.getItem("oriel.key")).toBe("the-key");
    expect(keysSent.at(-1)).toBe("the-key");
  });

  it("ignores a fragment with no code", async () => {
    const { result } = await load();
    await waitFor(() => expect(result.current).toBe("signed-out"));
    window.location.hash = "#somewhere";
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(posted).toEqual([]);
    expect(result.current).toBe("signed-out");
  });

  it("says a refused link was refused, apart from having no link", async () => {
    const { result } = await load("#code=stale");
    await waitFor(() => expect(result.current).toBe("link-refused"));
    expect(posted).toEqual(["stale"]);
    expect(window.location.hash).toBe("");
  });

  it("drops an old token link from the address and says it was refused, without sending it", async () => {
    const { result } = await load("#token=whatever");
    await waitFor(() => expect(result.current).toBe("link-refused"));
    expect(posted).toEqual([]);
    expect(window.location.hash).toBe("");
  });

  it("stays signed in on a reload, with the stored key", async () => {
    const first = await load(`#code=${GOOD}`);
    await waitFor(() => expect(first.result.current).toBe("signed-in"));
    cleanup();
    const { result } = await load();
    await waitFor(() => expect(result.current).toBe("signed-in"));
    expect(posted).toEqual([GOOD]);
  });

  it("keeps a signed-in tab signed in when an old link is opened", async () => {
    signedIn = true;
    window.localStorage.setItem("oriel.key", "the-key");
    const { result } = await load("#code=stale");
    await waitFor(() => expect(result.current).toBe("signed-in"));
  });
});
