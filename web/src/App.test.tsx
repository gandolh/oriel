// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Loaded with the file, so the first test in xterm.js doesn't spend its time limit on loading it.
import "./features/terminal/Terminal";
import { FakeEventsSocket, sessionStatus } from "./testing/events-socket";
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

let attach: { status: number; body: unknown };
let terminalActive: (active: boolean) => void;
const focusTerminal = vi.fn();
let alternate: boolean;

/** Stands for the terminal, which jsdom can't draw: one element per mount, on the screen it is told. */
function FakeTerminal({
  blockId,
  label,
  onActiveChange,
  onLink,
}: {
  blockId: string;
  label: string;
  onActiveChange(active: boolean): void;
  onLink(link: unknown): void;
}) {
  useEffect(() => {
    terminalActive = onActiveChange;
    onActiveChange(true);
    onLink({
      submit: () => true,
      focus: focusTerminal,
      alternate: () => alternate,
      onAlternateChange: () => () => {},
    });
    return () => onLink(null);
  }, [onActiveChange, onLink]);
  return <div data-testid="terminal">{`${label} ${blockId}`}</div>;
}

const block = (blockId: string, label = "work") => ({ status: 200, body: { id: "s1", label, blockId } });
const noBlock = { status: 200, body: { id: "s1", label: "work", blockId: null } };
const NO_BLOCK = "This session has no block to show.";
const terminal = () => screen.getByTestId("terminal");
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message to the terminal" });
const entry = () => screen.getByRole("button", { name: "Open work" });

async function openWork(reporting: string[] = []) {
  vi.doMock("./features/terminal", () => ({ TerminalView: FakeTerminal, useLeaveGuard: () => {} }));
  await showWork(reporting);
}

/** Opens the session in xterm.js itself, which jsdom runs but doesn't draw, and stops the clock. */
async function openWorkInXterm() {
  const listeners = { addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  vi.stubGlobal("matchMedia", () => ({ matches: false, ...listeners }));
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  await showWork();
  await act(async () => {
    await import("./features/terminal/Terminal");
  });
  vi.useFakeTimers();
  return screen.getByRole("region", { name: "Terminal: work" });
}

class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

async function showWork(reporting: string[] = []) {
  window.history.replaceState(null, "", "/");
  vi.resetModules();
  const { App } = await import("./App");
  render(<App />);
  await act(async () => {});
  FakeEventsSocket.latest().send({ type: "sessions", sessions: [sessionStatus("s1", { label: "work", reporting })] });
  await act(async () => fireEvent.click(entry()));
}

async function clickAgain() {
  await act(async () => fireEvent.click(entry()));
}

describe("App, with a session open", () => {
  beforeEach(() => {
    attach = block("b1");
    alternate = false;
    focusTerminal.mockClear();
    FakeEventsSocket.opened = [];
    vi.stubGlobal(
      "WebSocket",
      class {
        constructor(url: string, protocols: string[]) {
          return FakeEventsSocket.create(url, protocols);
        }
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path.endsWith("/attach")) return Response.json(attach.body, { status: attach.status });
        if (path === "/api/session") return Response.json({ signedIn: true });
        return Response.json({ ok: true, version: "1.0.0", rex: { state: "ready" } });
      }),
    );
  });

  afterEach(() => {
    vi.doUnmock("./features/terminal");
    vi.restoreAllMocks();
    window.localStorage.clear();
    resetAfterTest();
  });

  it("keeps the box open on the full screen only while the open block reports a status", async () => {
    alternate = true;
    await openWork(["b1"]);
    expect(box().disabled).toBe(false);
    FakeEventsSocket.latest().send({
      type: "session",
      session: sessionStatus("s1", { label: "work", reporting: ["b2"] }),
    });
    expect(box().disabled).toBe(true);
  });

  it("keeps the terminal and the box's text on a click on the open session, and takes the new label", async () => {
    await openWork();
    const before = terminal();
    await userEvent.type(box(), "half a message");
    attach = block("b1", "renamed");
    await clickAgain();
    expect(terminal()).toBe(before);
    expect(terminal().textContent).toBe("renamed b1");
    expect(box().value).toBe("half a message");
    expect(focusTerminal).toHaveBeenCalledTimes(1);
  });

  it("follows the focus to another block", async () => {
    await openWork();
    attach = block("b2");
    await clickAgain();
    expect(terminal().textContent).toBe("work b2");
    expect(focusTerminal).not.toHaveBeenCalled();
  });

  it("changes nothing when the attach is refused", async () => {
    await openWork();
    const before = terminal();
    await userEvent.type(box(), "half a message");
    attach = { status: 500, body: { code: "internal", message: "no" } };
    await clickAgain();
    expect(terminal()).toBe(before);
    expect(box().value).toBe("half a message");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens a session whose terminal has stopped afresh", async () => {
    await openWork();
    const before = terminal();
    act(() => terminalActive(false));
    await clickAgain();
    expect(terminal()).not.toBe(before);
  });

  it("says for ten seconds that the session has no block, and keeps the terminal and the box's text", async () => {
    const section = await openWorkInXterm();
    const xterm = section.querySelector(".xterm");
    expect(xterm).not.toBeNull();
    fireEvent.input(box(), { target: { value: "half a message" } });
    attach = noBlock;
    await clickAgain();
    expect(within(section).getByRole("alert").textContent).toBe(NO_BLOCK);
    await advance(9_999);
    expect(within(section).getByRole("alert").textContent).toBe(NO_BLOCK);
    await advance(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("region", { name: "Terminal: work" })).toBe(section);
    expect(section.querySelector(".xterm")).toBe(xterm);
    expect(box().value).toBe("half a message");
  });

  it("gives each click on a session without a block its own ten seconds", async () => {
    await openWorkInXterm();
    attach = noBlock;
    await clickAgain();
    await advance(6_000);
    await clickAgain();
    await advance(9_999);
    expect(screen.getByRole("alert").textContent).toBe(NO_BLOCK);
    await advance(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
