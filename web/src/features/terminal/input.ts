import type { RexKey, ViewerClientMessage } from "@oriel/shared";
import { refusal } from "../../lib/limits";
import { KeyboardBridge } from "./keyboard";
import type { KeyEventLike } from "./keys";
import type { SizeKeeper } from "./sizes";

/** What the input needs from the terminal on the page. */
export interface InputTarget {
  send(message: ViewerClientMessage): boolean;
  selection(): string;
  clearSelection(): void;
  copy(text: string): void;
  /** A paste or composed text that was not sent, and why. */
  refused(reason: string): void;
  scrollToBottom(): void;
}

interface DomKeyEvent extends KeyEventLike {
  preventDefault(): void;
  stopPropagation(): void;
}

interface DomPasteEvent {
  clipboardData: { getData(format: string): string } | null;
  preventDefault(): void;
  stopPropagation(): void;
}

const MODIFIER_CODES = new Set([
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "CapsLock",
  "NumLock",
]);

function enter(action: "press" | "release"): RexKey {
  return { key: "enter", mods: "", consumed_mods: "", text: "", unshifted_codepoint: 0, composing: false, action };
}

/**
 * The page's typing, as the terminal's wrapper catches it before xterm.js does. Keys go to Rex as keys, a paste,
 * a finished composition and text inserted without a key as text, and the block is claimed first when its size doesn't fit the pane.
 * xterm.js still sees a composition, which it draws until the text is done.
 */
export class TerminalInput {
  private readonly target: InputTarget;
  private readonly sizes: SizeKeeper;
  private readonly bridge = new KeyboardBridge();

  constructor(target: InputTarget, sizes: SizeKeeper) {
    this.target = target;
    this.sizes = sizes;
  }

  setLayout(layout: ReadonlyMap<string, string> | null): void {
    this.bridge.setLayout(layout);
  }

  keyDown(event: DomKeyEvent): void {
    const decision = this.bridge.keyDown(event, this.target.selection() !== "");
    if (decision.kind === "compose") return;
    event.stopPropagation();
    if (decision.kind === "paste") return;
    event.preventDefault();
    if (decision.kind === "copy") {
      const text = this.target.selection();
      if (text !== "") this.target.copy(text);
      this.target.clearSelection();
      return;
    }
    if (decision.kind !== "send") return;
    this.claim();
    this.target.send({ type: "key", key: decision.key });
    if (!MODIFIER_CODES.has(event.code)) this.target.scrollToBottom();
  }

  keyUp(event: DomKeyEvent): void {
    const decision = this.bridge.keyUp(event);
    if (decision.kind !== "send") return;
    event.stopPropagation();
    event.preventDefault();
    this.target.send({ type: "key", key: decision.key });
  }

  paste(event: DomPasteEvent): void {
    event.stopPropagation();
    event.preventDefault();
    // Windows hands over "\r\n", which a shell takes as two line ends.
    const text = (event.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    if (text === "") return;
    const reason = refusal(text);
    if (reason !== null) {
      this.target.refused(reason);
      return;
    }
    this.claim();
    this.target.send({ type: "paste", text });
    this.target.scrollToBottom();
  }

  composed(text: string): void {
    if (text === "") return;
    const reason = refusal(text);
    if (reason !== null) {
      this.target.refused(reason);
      return;
    }
    this.claim();
    this.target.send({ type: "input", data: text });
  }

  /**
   * Text written elsewhere on the page, sent in one go: one paste (bracketed for a program that asked, so several
   * lines arrive as one message), then Enter pressed and released. False when the socket isn't open, and then
   * nothing went.
   */
  submit(text: string): boolean {
    this.claim();
    if (!this.target.send({ type: "paste", text })) return false;
    this.target.send({ type: "key", key: enter("press") });
    this.target.send({ type: "key", key: enter("release") });
    this.target.scrollToBottom();
    return true;
  }

  focus(inside: boolean): void {
    if (!inside) this.bridge.reset();
    this.target.send({ type: "focus", action: inside ? "in" : "out" });
  }

  private claim(): void {
    const resize = this.sizes.beforeTyping();
    if (resize) this.target.send(resize);
  }
}
