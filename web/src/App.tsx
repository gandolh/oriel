import { Suspense, useCallback, useState } from "react";
import { SignIn, useAccess } from "./features/access";
import { MessageBox, MessageBoxSwitch, useMessageBoxShown, type MessageTarget } from "./features/compose";
import { HealthStatus, useHealth } from "./features/health";
import { NewSession, SessionList, useOpenSession, useSessions } from "./features/sessions";
import { TerminalView, useLeaveGuard } from "./features/terminal";
import { ThemeSwitch } from "./features/theme";

export function App() {
  const access = useAccess();
  if (access === "checking") return null;
  if (access === "signed-out" || access === "link-refused") return <SignIn refused={access === "link-refused"} />;
  return <Shell />;
}

function Shell() {
  const health = useHealth();
  const sessions = useSessions();
  const { state: opened, open } = useOpenSession();
  const [active, setActive] = useState(false);
  const [link, setLink] = useState<MessageTarget | null>(null);
  const [boxShown, setBoxShown] = useMessageBoxShown();
  useLeaveGuard(active);
  const { refresh } = sessions;
  const onCreated = useCallback(
    (session: { id: string }) => {
      refresh();
      open(session.id);
    },
    [refresh, open],
  );
  const openId = opened.status === "open" ? opened.block.sessionId : opened.status === "none" ? null : opened.sessionId;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line px-4 py-2">
        <div className="flex items-center gap-2">
          <img src="/mark-32.png" alt="" width={32} height={32} className="size-8 pixelated" />
          <h1 translate="no" className="m-0 text-body font-bold">
            Oriel
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <MessageBoxSwitch shown={boxShown} onShownChange={setBoxShown} />
          <ThemeSwitch />
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col wide:flex-row">
        <aside className="flex shrink-0 flex-col gap-6 overflow-y-auto border-b border-line p-4 wide:w-64 wide:border-r wide:border-b-0">
          <SessionList state={sessions.state} openId={openId} onOpen={open} />
          <NewSession onCreated={onCreated} />
          <div className="mt-auto text-small text-ink-muted">
            <HealthStatus state={health} />
          </div>
        </aside>
        <main className="flex min-h-0 min-w-0 flex-1 flex-col p-3">
          {opened.status === "open" ? (
            <>
              <div className="flex min-h-0 flex-1 flex-col">
                <Suspense fallback={<Placeholder opened={{ status: "opening", sessionId: opened.block.sessionId }} />}>
                  <TerminalView
                    key={`${opened.block.sessionId}/${opened.block.blockId}`}
                    sessionId={opened.block.sessionId}
                    blockId={opened.block.blockId}
                    label={opened.block.label}
                    onActiveChange={setActive}
                    onLink={setLink}
                  />
                </Suspense>
              </div>
              {/* The avatars' strip, a gap until they come: its floor is the box's top edge, or the page's bottom. */}
              <div className="h-2 shrink-0" />
              {boxShown && (
                <MessageBox
                  key={`${opened.block.sessionId}/${opened.block.blockId}`}
                  sessionId={opened.block.sessionId}
                  target={link}
                />
              )}
            </>
          ) : (
            <Placeholder opened={opened} />
          )}
        </main>
      </div>
    </div>
  );
}

function Placeholder({ opened }: { opened: ReturnType<typeof useOpenSession>["state"] }) {
  return (
    <div className="grid flex-1 place-content-center rounded-card bg-surface p-6 text-center text-ink-muted">
      {opened.status === "opening" && <p className="m-0">Opening the session…</p>}
      {opened.status === "failed" && (
        <p role="alert" className="m-0 text-danger">
          {opened.message}
        </p>
      )}
      {opened.status === "none" && <p className="m-0">Pick a session, or make one, to see its terminal here.</p>}
    </div>
  );
}
