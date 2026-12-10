import { describe, expect, it } from "vitest";
import { KeyboardBridge } from "./keyboard";
import type { KeyEventLike } from "./keys";

function keyEvent(init: Partial<KeyEventLike> & { code: string; key: string }): KeyEventLike {
  return {
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    getModifierState: () => false,
    ...init,
  };
}

const ctrlC = keyEvent({ code: "KeyC", key: "c", ctrlKey: true });

describe("KeyboardBridge", () => {
  it("sends Ctrl+C to the program when nothing is selected", () => {
    const decision = new KeyboardBridge().keyDown(ctrlC, false);
    expect(decision).toMatchObject({ kind: "send", key: { key: "key_c", mods: "ctrl", action: "press" } });
  });

  it("copies on Ctrl+C with a selection, and on Ctrl+Shift+C always", () => {
    const bridge = new KeyboardBridge();
    expect(bridge.keyDown(ctrlC, true)).toEqual({ kind: "copy" });
    expect(bridge.keyDown(keyEvent({ code: "KeyC", key: "C", ctrlKey: true, shiftKey: true }), false)).toEqual({
      kind: "copy",
    });
  });

  it("lets the browser paste on Ctrl+V and Ctrl+Shift+V", () => {
    const bridge = new KeyboardBridge();
    expect(bridge.keyDown(keyEvent({ code: "KeyV", key: "v", ctrlKey: true }), false)).toEqual({ kind: "paste" });
    expect(bridge.keyDown(keyEvent({ code: "KeyV", key: "V", ctrlKey: true, shiftKey: true }), false)).toEqual({
      kind: "paste",
    });
  });

  it("sends Ctrl+Alt+V, which isn't a paste", () => {
    const decision = new KeyboardBridge().keyDown(
      keyEvent({ code: "KeyV", key: "v", ctrlKey: true, altKey: true }),
      false,
    );
    expect(decision.kind).toBe("send");
  });

  it("leaves a composition and a dead key to the input method", () => {
    const bridge = new KeyboardBridge();
    expect(bridge.keyDown(keyEvent({ code: "KeyA", key: "a", isComposing: true }), false)).toEqual({ kind: "compose" });
    expect(bridge.keyDown(keyEvent({ code: "KeyA", key: "Process" }), false)).toEqual({ kind: "compose" });
    expect(bridge.keyDown(keyEvent({ code: "Quote", key: "Dead" }), false)).toEqual({ kind: "compose" });
  });

  it("marks a held key's repeats", () => {
    const decision = new KeyboardBridge().keyDown(keyEvent({ code: "KeyJ", key: "j", repeat: true }), false);
    expect(decision).toMatchObject({ kind: "send", key: { action: "repeat" } });
  });

  it("releases only keys whose press it sent", () => {
    const bridge = new KeyboardBridge();
    expect(bridge.keyUp(keyEvent({ code: "KeyV", key: "v", ctrlKey: true }))).toEqual({ kind: "drop" });
    bridge.keyDown(keyEvent({ code: "KeyA", key: "a" }), false);
    expect(bridge.keyUp(keyEvent({ code: "KeyA", key: "a" }))).toMatchObject({
      kind: "send",
      key: { key: "key_a", action: "release", text: "" },
    });
    expect(bridge.keyUp(keyEvent({ code: "KeyA", key: "a" }))).toEqual({ kind: "drop" });
  });

  it("keeps a right-hand modifier's side until its release, and forgets it on reset", () => {
    const bridge = new KeyboardBridge();
    bridge.keyDown(keyEvent({ code: "ShiftRight", key: "Shift", shiftKey: true }), false);
    const held = bridge.keyDown(keyEvent({ code: "KeyA", key: "A", shiftKey: true }), false);
    expect(held).toMatchObject({ kind: "send", key: { mods: "shift+shift_side" } });
    bridge.reset();
    expect(bridge.keyUp(keyEvent({ code: "KeyA", key: "a" }))).toEqual({ kind: "drop" });
    const after = bridge.keyDown(keyEvent({ code: "KeyA", key: "A", shiftKey: true }), false);
    expect(after).toMatchObject({ kind: "send", key: { mods: "shift" } });
  });

  it("follows the keyboard layout it was given", () => {
    const bridge = new KeyboardBridge();
    bridge.setLayout(new Map([["KeyY", "z"]]));
    const decision = bridge.keyDown(keyEvent({ code: "KeyY", key: "z", ctrlKey: true }), false);
    expect(decision).toMatchObject({ kind: "send", key: { key: "key_y", unshifted_codepoint: 0x7a } });
  });
});
