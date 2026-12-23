import type { TerminalInput } from "./input";
import type { ConnectionStatus } from "./viewer-connection";

interface KeyboardWithLayout {
  getLayoutMap(): Promise<ReadonlyMap<string, string>>;
}

function readLayout(input: TerminalInput): void {
  const keyboard = (navigator as Navigator & { keyboard?: Partial<KeyboardWithLayout> }).keyboard;
  if (typeof keyboard?.getLayoutMap !== "function") return;
  keyboard.getLayoutMap().then(
    (layout) => input.setLayout(layout),
    () => input.setLayout(null),
  );
}

/** The terminal's own textarea is the only one in the pane. */
function fromTerminal(event: Event): boolean {
  return event.target instanceof HTMLTextAreaElement;
}

/** Listens for the typing in the pane and gives it to the input. Returns what takes the listeners off again. */
export function listenToTyping(pane: HTMLElement, input: TerminalInput): () => void {
  const listening = new AbortController();
  const { signal } = listening;
  const captured = { capture: true, signal };
  pane.addEventListener("keydown", (event) => input.keyDown(event), captured);
  pane.addEventListener("keyup", (event) => input.keyUp(event), captured);
  pane.addEventListener("paste", (event) => input.paste(event), captured);
  let composing = false;
  pane.addEventListener("compositionstart", () => (composing = true), { signal });
  pane.addEventListener(
    "compositionend",
    (event) => {
      composing = false;
      input.composed(event.data);
    },
    { signal },
  );
  // Text with no key press behind it (the emoji panel, dictation). Captured, so it is read before xterm.js sees it.
  pane.addEventListener(
    "input",
    (event) => {
      const { target } = event;
      if (!(event instanceof InputEvent) || !(target instanceof HTMLTextAreaElement)) return;
      if (event.inputType !== "insertText" || composing || event.isComposing) return;
      input.composed(event.data ?? "");
      target.value = "";
    },
    captured,
  );
  pane.addEventListener(
    "focusin",
    (event) => {
      if (!fromTerminal(event)) return;
      readLayout(input);
      input.focus(true);
    },
    { signal },
  );
  pane.addEventListener(
    "focusout",
    (event) => {
      if (fromTerminal(event)) input.focus(false);
    },
    { signal },
  );
  return () => listening.abort();
}

/**
 * Says the terminal's focus at each socket's first snapshot: the focus taken as the session opened was said
 * before the socket was open, and a new socket hasn't heard it at all.
 */
export function sayFocusAtFirstSnapshot(pane: HTMLElement, input: TerminalInput) {
  let due = true;
  return {
    status(status: ConnectionStatus): void {
      if (status.kind === "connecting") due = true;
    },
    snapshot(): void {
      if (!due) return;
      due = false;
      const focused = document.activeElement;
      if (document.hasFocus() && focused instanceof HTMLTextAreaElement && pane.contains(focused)) input.focus(true);
    },
  };
}
