import { useState } from "react";
import { vi } from "vitest";
import { AvatarsSwitch, useAvatarsShown } from "../features/avatars";
import { MessageBox, MessageBoxSwitch, type MessageTarget } from "../features/compose";
import { NewSession, SessionList, useOpenSession } from "../features/sessions";
import { ThemeSwitch } from "../features/theme";
import { sessionStatus } from "../testing/events-socket";

type SessionsState = Parameters<typeof useOpenSession>[0];

const SESSIONS: SessionsState = { status: "ok", sessions: [sessionStatus("work"), sessionStatus("play")] };

const terminal: MessageTarget = {
  submit: () => true,
  focus: () => undefined,
  alternate: () => false,
  onAlternateChange: () => () => undefined,
};

/** Every control an agent could meet in the page, wired as `App` wires them, around a fixed list of two sessions. */
export function AgentPage() {
  const { state, open } = useOpenSession(SESSIONS);
  const [shown, setShown] = useState(true);
  const [avatars, setAvatars] = useAvatarsShown();
  const [made, setMade] = useState<string | null>(null);
  const openId = state.status === "open" ? state.block.sessionId : null;
  return (
    <>
      <ThemeSwitch />
      <MessageBoxSwitch shown={shown} onShownChange={setShown} />
      <AvatarsSwitch shown={avatars} onShownChange={setAvatars} />
      <SessionList state={SESSIONS} openId={openId} onOpen={open} />
      <NewSession onCreated={(session) => setMade(session.id)} />
      {made !== null && <p>Made {made}</p>}
      {shown && <MessageBox sessionId={openId ?? "work"} target={terminal} />}
    </>
  );
}

/**
 * Stands in for Oriel: it answers making a session, attaching one and saying one was seen, and keeps every request
 * as "METHOD path", so a test sees what an agent's step reached. Nothing goes to Rex.
 */
export function fakeOriel(): string[] {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      requests.push(`${init?.method ?? "GET"} ${path}`);
      if (path === "/api/sessions") return Response.json({ id: "made", blockId: "made-block" });
      const attached = /^\/api\/sessions\/([^/]+)\/attach$/.exec(path)?.[1];
      if (attached !== undefined) return Response.json({ id: attached, label: attached, blockId: `${attached}-block` });
      const seen = /^\/api\/sessions\/([^/]+)\/seen$/.exec(path)?.[1];
      if (seen !== undefined) return Response.json(sessionStatus(seen));
      return Response.json({ code: "not_found", message: "Not in this test." }, { status: 404 });
    }),
  );
  return requests;
}

/** A first visit: no theme kept, so Light is checked. */
export function freshTheme(): void {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined }));
}
