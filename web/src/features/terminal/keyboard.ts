import type { RexKey } from "@oriel/shared";
import { ModifierSides, toRexKey, type KeyEventLike } from "./keys";

/** What the page does with one key event. */
export type KeyDecision =
  { kind: "send"; key: RexKey } | { kind: "copy" } | { kind: "paste" } | { kind: "compose" } | { kind: "drop" };

function onlyCtrl(event: KeyEventLike): boolean {
  return event.ctrlKey && !event.altKey && !event.metaKey && !event.getModifierState("AltGraph");
}

/**
 * Decides, for each key event in the terminal, whether it goes to Rex as a key, copies the selection, lets the
 * browser paste (its paste event carries the text, with no clipboard prompt), or belongs to a composition (an
 * input method or a dead key, which xterm.js shows until the text is done). Copy and paste follow Windows
 * Terminal.
 */
export class KeyboardBridge {
  private readonly sides = new ModifierSides();
  private readonly pressed = new Set<string>();
  private layout: ReadonlyMap<string, string> | null = null;

  setLayout(layout: ReadonlyMap<string, string> | null): void {
    this.layout = layout;
  }

  keyDown(event: KeyEventLike, hasSelection: boolean): KeyDecision {
    if (event.isComposing || event.key === "Process" || event.key === "Dead") return { kind: "compose" };
    if (onlyCtrl(event) && event.code === "KeyV") return { kind: "paste" };
    if (onlyCtrl(event) && event.code === "KeyC" && (hasSelection || event.shiftKey)) return { kind: "copy" };
    this.sides.note(event.code, true);
    this.pressed.add(event.code);
    return { kind: "send", key: toRexKey(event, event.repeat ? "repeat" : "press", this.sides, this.layout) };
  }

  keyUp(event: KeyEventLike): KeyDecision {
    if (!this.pressed.delete(event.code)) return { kind: "drop" };
    const key = toRexKey(event, "release", this.sides, this.layout);
    this.sides.note(event.code, false);
    return { kind: "send", key };
  }

  /** The terminal lost focus: its keys' releases won't arrive. */
  reset(): void {
    this.pressed.clear();
    this.sides.clear();
  }
}
