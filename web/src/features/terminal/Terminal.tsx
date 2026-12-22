import type { BlockTheme } from "@oriel/shared";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { viewerProtocols, viewerUrl } from "../../lib/api";
import { cn } from "../../lib/cn";
import { boundCounts } from "./bounded-counts";
import { TerminalInput } from "./input";
import { TerminalMouse } from "./mouse";
import { Pictures } from "./pictures";
import { SizeKeeper, type Size } from "./sizes";
import { pageTheme, xtermTheme } from "./theme";
import { ViewerConnection, type ConnectionStatus } from "./viewer-connection";
import { countWidthsAsUnicode11 } from "./widths";

const SCROLLBACK = 5_000;
const NOTICE_MS = 10_000;

interface KeyboardWithLayout {
  getLayoutMap(): Promise<ReadonlyMap<string, string>>;
}

/** What the rest of the page may do with the live terminal: type into it, focus it, and see its screen. */
export interface TerminalLink {
  /** One paste of the text, then Enter, after a claim when the sizes differ. False when the socket isn't open. */
  submit(text: string): boolean;
  focus(): void;
  /** Whether the block shows its alternate screen, as full-screen programs (vim, less, htop) draw on. */
  alternate(): boolean;
  /** Calls the listener when the block moves between its screens; returns the unsubscribe. */
  onAlternateChange(listener: (alternate: boolean) => void): () => void;
}

export interface TerminalViewProps {
  sessionId: string;
  blockId: string;
  label: string;
  /** Told whether the terminal is still connected or trying to be. */
  onActiveChange?: (active: boolean) => void;
  /** Given the terminal's link once it is set up, and null when it goes away. */
  onLink?: (link: TerminalLink | null) => void;
}

function statusLine(status: ConnectionStatus, exitCode: number | null): string {
  switch (status.kind) {
    case "connecting":
      return "Connecting…";
    case "opening":
      return status.tooLarge
        ? `This terminal is too large to show (${status.tooLarge.cols} × ${status.tooLarge.rows}).`
        : "Rex is opening the block…";
    case "live":
      return exitCode === null ? "" : `The program exited with code ${exitCode}.`;
    case "retrying":
      return `Lost the connection to Oriel. Trying again in ${Math.round(status.delayMs / 1000)} s…`;
    case "stopped":
      return status.message ?? "";
  }
}

function fittedSize(fit: FitAddon): Size | null {
  const proposed = fit.proposeDimensions();
  if (!proposed || !Number.isFinite(proposed.cols) || !Number.isFinite(proposed.rows)) return null;
  const bound = (value: number) => Math.min(1000, Math.max(1, value));
  return { cols: bound(proposed.cols), rows: bound(proposed.rows) };
}

/** The WebGL renderer, or xterm.js's DOM renderer when WebGL isn't there or its context is lost. */
function loadWebgl(term: Terminal): void {
  try {
    const webgl = new WebglAddon();
    webgl.onContextLoss(() => webgl.dispose());
    term.loadAddon(webgl);
  } catch {
    return;
  }
}

function readLayout(input: TerminalInput): void {
  const keyboard = (navigator as Navigator & { keyboard?: Partial<KeyboardWithLayout> }).keyboard;
  if (typeof keyboard?.getLayoutMap !== "function") return;
  keyboard.getLayoutMap().then(
    (layout) => input.setLayout(layout),
    () => input.setLayout(null),
  );
}

/** One Rex block, live: the viewer socket's screen in xterm.js, the page's typing sent back to Rex. */
export function TerminalView({ sessionId, blockId, label, onActiveChange, onLink }: TerminalViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<ConnectionStatus>({ kind: "connecting" });
  const [exitCode, setExitCode] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [background, setBackground] = useState<string | null>(null);

  const active = status.kind !== "stopped";
  useEffect(() => {
    onActiveChange?.(active);
  }, [active, onActiveChange]);
  useEffect(() => () => onActiveChange?.(false), [onActiveChange]);
  const announceLink = useEffectEvent((link: TerminalLink | null) => onLink?.(link));

  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const frame = frameRef.current;
    const pane = paneRef.current;
    if (!frame || !pane) return;
    const style = getComputedStyle(pane);
    const term = new Terminal({
      scrollback: SCROLLBACK,
      allowProposedApi: true,
      fontFamily: style.fontFamily,
      fontSize: Number.parseFloat(style.fontSize) || 14,
      theme: pageTheme(frame),
    });
    boundCounts(term);
    countWidthsAsUnicode11(term);
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(pane);
    loadWebgl(term);
    const pictures = new Pictures(term);

    const sizes = new SizeKeeper();
    let rexTheme: BlockTheme | null = null;
    const applyTheme = () => {
      term.options.theme = xtermTheme(rexTheme, pageTheme(frame));
      setBackground(rexTheme?.background ?? null);
    };

    const connection = new ViewerConnection({
      url: viewerUrl(sessionId, blockId),
      protocols: viewerProtocols,
      events: {
        status: setStatus,
        snapshot: (snapshot) => {
          pictures.restart(snapshot.cols, snapshot.rows, snapshot.cell, snapshot.data);
          sizes.restart({ cols: snapshot.cols, rows: snapshot.rows });
          rexTheme = snapshot.theme;
          applyTheme();
          setExitCode(snapshot.exitCode);
          askForPane();
        },
        bytes: (data) => pictures.write(data),
        resize: (cols, rows, cell) => {
          pictures.resize(cols, rows, cell);
          sizes.setBlock({ cols, rows });
          askForPane();
        },
        theme: (theme) => {
          rexTheme = theme;
          applyTheme();
        },
        exited: setExitCode,
        error: (_code, message) => setNotice(message),
      },
    });

    const input = new TerminalInput(
      {
        send: (message) => connection.send(message),
        selection: () => term.getSelection(),
        clearSelection: () => term.clearSelection(),
        copy: (text) => {
          navigator.clipboard
            .writeText(text)
            .catch(() => setNotice("The browser didn't let Oriel copy the selection."));
        },
        refused: setNotice,
        scrollToBottom: () => term.scrollToBottom(),
      },
      sizes,
    );

    const mouse = new TerminalMouse(
      {
        send: (message) => connection.send(message),
        tracking: () => term.modes.mouseTrackingMode,
        alternate: () => term.buffer.active.type === "alternate",
        size: () => ({ cols: term.cols, rows: term.rows }),
        screen: () => term.element?.querySelector(".xterm-screen")?.getBoundingClientRect() ?? null,
      },
      sizes,
    );

    function askForPane(): void {
      sizes.setFitted(fittedSize(fit));
      const resize = sizes.request();
      if (resize) connection.send(resize);
    }

    const fromTerminal = (event: Event) => event.target === term.textarea;
    const onKeyDown = (event: KeyboardEvent) => input.keyDown(event);
    const onKeyUp = (event: KeyboardEvent) => input.keyUp(event);
    const onPaste = (event: ClipboardEvent) => input.paste(event);
    const onCompositionEnd = (event: CompositionEvent) => input.composed(event.data);
    const onFocusIn = (event: FocusEvent) => {
      if (!fromTerminal(event)) return;
      readLayout(input);
      input.focus(true);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (fromTerminal(event)) input.focus(false);
    };
    // xterm.js still sees a button go down: it focuses the terminal, and selects when the page has the mouse.
    const onMouseDown = (event: MouseEvent) => mouse.down(event);
    const onMouseMove = (event: MouseEvent) => mouse.move(event);
    const onMouseUp = (event: MouseEvent) => mouse.up(event);
    const onWheel = (event: WheelEvent) => {
      const route = mouse.wheel(event);
      if (route === "page") return; // xterm.js scrolls the page's history
      event.stopPropagation();
      if (route !== "browser") event.preventDefault();
    };
    const onContextMenu = (event: MouseEvent) => {
      if (!mouse.menuBelongsToProgram()) return;
      event.stopPropagation();
      event.preventDefault();
    };
    pane.addEventListener("keydown", onKeyDown, { capture: true });
    pane.addEventListener("keyup", onKeyUp, { capture: true });
    pane.addEventListener("paste", onPaste, { capture: true });
    pane.addEventListener("compositionend", onCompositionEnd);
    pane.addEventListener("focusin", onFocusIn);
    pane.addEventListener("focusout", onFocusOut);
    pane.addEventListener("mousedown", onMouseDown, { capture: true });
    pane.addEventListener("wheel", onWheel, { capture: true, passive: false });
    pane.addEventListener("contextmenu", onContextMenu, { capture: true });
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);

    let measuring = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(measuring);
      measuring = requestAnimationFrame(askForPane);
    });
    observer.observe(pane);

    const themeWatch = new MutationObserver(applyTheme);
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    systemTheme.addEventListener("change", applyTheme);

    connection.start();
    term.focus();
    announceLink({
      submit: (text) => input.submit(text),
      focus: () => term.focus(),
      alternate: () => term.buffer.active.type === "alternate",
      onAlternateChange: (listener) => {
        const subscription = term.buffer.onBufferChange((buffer) => listener(buffer.type === "alternate"));
        return () => subscription.dispose();
      },
    });

    return () => {
      announceLink(null);
      connection.stop();
      observer.disconnect();
      cancelAnimationFrame(measuring);
      themeWatch.disconnect();
      systemTheme.removeEventListener("change", applyTheme);
      pane.removeEventListener("keydown", onKeyDown, { capture: true });
      pane.removeEventListener("keyup", onKeyUp, { capture: true });
      pane.removeEventListener("paste", onPaste, { capture: true });
      pane.removeEventListener("compositionend", onCompositionEnd);
      pane.removeEventListener("focusin", onFocusIn);
      pane.removeEventListener("focusout", onFocusOut);
      pane.removeEventListener("mousedown", onMouseDown, { capture: true });
      pane.removeEventListener("wheel", onWheel, { capture: true });
      pane.removeEventListener("contextmenu", onContextMenu, { capture: true });
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      mouse.stop();
      pictures.dispose();
      term.dispose();
    };
  }, [sessionId, blockId]);

  const line = statusLine(status, exitCode);
  return (
    <section aria-label={`Terminal: ${label}`} className="flex size-full min-h-0 flex-col gap-2">
      <div className="flex min-h-6 flex-wrap items-baseline gap-x-3 text-small">
        <h2 className="m-0 truncate text-small font-semibold">{label}</h2>
        <p role="status" className={cn("m-0 text-ink-muted", status.kind === "stopped" && "text-danger")}>
          {line}
        </p>
        {notice && (
          <p role="alert" className="m-0 text-danger">
            {notice}
          </p>
        )}
      </div>
      <div ref={frameRef} className="min-h-0 flex-1 overflow-hidden rounded-card bg-surface p-2 text-ink outline-focus">
        <div
          ref={paneRef}
          className="size-full font-mono text-small"
          style={background ? { backgroundColor: background } : undefined}
        />
      </div>
    </section>
  );
}
