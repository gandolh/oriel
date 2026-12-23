// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { KEY_HEADER } from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEventsSocket } from "../../testing/events-socket";
import { advance, resetAfterTest, setVisibility } from "../../testing/helpers";

const GOOD = "good.code";
let signedIn: boolean;
let posted: string[];
let keysSent: (string | null)[];
let down: boolean;
let sessionChecks: number;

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
      sessionChecks += 1;
      if (down) throw new TypeError("Failed to fetch");
      const sent = new Headers(init?.headers).get(KEY_HEADER);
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
    down = false;
    sessionChecks = 0;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    window.localStorage.clear();
    vi.stubGlobal("fetch", fakeServer());
  });
  afterEach(resetAfterTest);

  it("checks the session again while Oriel is unreachable, and asks for sign-in once it answers", async () => {
    vi.useFakeTimers();
    down = true;
    const { result } = await load();
    await advance(0);
    expect(result.current).toBe("unreachable");
    await advance(3_000);
    expect(sessionChecks).toBe(2);
    expect(result.current).toBe("unreachable");
    down = false;
    await advance(3_000);
    expect(result.current).toBe("signed-out");
    await advance(30_000);
    expect(sessionChecks).toBe(3);
  });

  it("pauses the retry in a hidden tab and retries as soon as the tab is visible again", async () => {
    vi.useFakeTimers();
    down = true;
    const { result } = await load();
    await advance(0);
    expect(result.current).toBe("unreachable");
    setVisibility("hidden");
    await advance(30_000);
    expect(sessionChecks).toBe(1);
    down = false;
    setVisibility("visible");
    await advance(0);
    expect(sessionChecks).toBe(2);
    expect(result.current).toBe("signed-out");
  });

  it("asks nothing when a signed-in tab that owes no retry becomes visible or is focused", async () => {
    vi.useFakeTimers();
    signedIn = true;
    window.localStorage.setItem("oriel.key", "the-key");
    const { result } = await load();
    await advance(0);
    expect(result.current).toBe("signed-in");
    setVisibility("hidden");
    setVisibility("visible");
    window.dispatchEvent(new Event("focus"));
    await advance(0);
    expect(sessionChecks).toBe(1);
  });

  it("stops checking once unmounted", async () => {
    vi.useFakeTimers();
    down = true;
    const { unmount } = await load();
    await advance(0);
    unmount();
    await advance(30_000);
    expect(sessionChecks).toBe(1);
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

  async function loadWithEvents() {
    window.history.replaceState(null, "", "/");
    vi.resetModules();
    const { useAccess } = await import("./useAccess");
    const { useSessions } = await import("../sessions");
    return renderHook(() => ({ access: useAccess(), sessions: useSessions(FakeEventsSocket.create) }));
  }

  it("shows sign-in when the events socket drops and the sign-in has ended, and not while unanswered", async () => {
    vi.useFakeTimers();
    signedIn = true;
    window.localStorage.setItem("oriel.key", "the-key");
    FakeEventsSocket.opened = [];
    const { result } = await loadWithEvents();
    await advance(0);
    expect(result.current.access).toBe("signed-in");
    signedIn = false;
    down = true;
    FakeEventsSocket.latest().drop();
    await advance(0);
    expect(sessionChecks).toBe(2);
    expect(result.current.access).toBe("signed-in");
    down = false;
    await advance(1_000);
    FakeEventsSocket.latest().drop();
    await advance(0);
    expect(result.current.access).toBe("signed-out");
  });

  it("asks again from the sign-in screen when the page comes back to the front", async () => {
    const { result } = await load();
    await waitFor(() => expect(result.current).toBe("signed-out"));
    signedIn = true;
    window.localStorage.setItem("oriel.key", "the-key");
    setVisibility("hidden");
    expect(sessionChecks).toBe(1);
    setVisibility("visible");
    await waitFor(() => expect(result.current).toBe("signed-in"));
  });

  it("asks again when the window is focused, and keeps a refused link's words while unanswered", async () => {
    const { result } = await load("#code=stale");
    await waitFor(() => expect(result.current).toBe("link-refused"));
    down = true;
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(sessionChecks).toBe(2));
    expect(result.current).toBe("link-refused");
    down = false;
    signedIn = true;
    window.localStorage.setItem("oriel.key", "the-key");
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(result.current).toBe("signed-in"));
  });
});
