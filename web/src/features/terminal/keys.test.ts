import { describe, expect, it } from "vitest";
import { ModifierSides, rexKeyName, toRexKey, unshiftedCodepoint, type KeyEventLike } from "./keys";

function keyEvent(init: Partial<KeyEventLike> & { code: string; key: string }, states: string[] = []): KeyEventLike {
  return {
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    getModifierState: (name) => states.includes(name),
    ...init,
  };
}

describe("rexKeyName", () => {
  it.each([
    ["KeyA", "key_a"],
    ["Digit1", "digit_1"],
    ["F5", "f5"],
    ["F12", "f12"],
    ["ArrowUp", "arrow_up"],
    ["ShiftRight", "shift_right"],
    ["Numpad7", "numpad_7"],
    ["NumpadMemoryAdd", "numpad_memory_add"],
    ["LaunchApp1", "launch_app_1"],
    ["IntlRo", "intl_ro"],
    ["Backquote", "backquote"],
  ])("spells %s as %s", (code, name) => {
    expect(rexKeyName(code)).toBe(name);
  });

  it("names a key Rex doesn't list unidentified", () => {
    expect(rexKeyName("Lang1")).toBe("unidentified");
    expect(rexKeyName("")).toBe("unidentified");
  });
});

describe("unshiftedCodepoint", () => {
  it("takes the layout's character first", () => {
    const layout = new Map([["KeyZ", "y"]]);
    expect(unshiftedCodepoint(keyEvent({ code: "KeyZ", key: "y" }), layout)).toBe(0x79);
  });

  it("falls back to the letter, digit or space the code names", () => {
    expect(unshiftedCodepoint(keyEvent({ code: "KeyN", key: "N", shiftKey: true }), null)).toBe(0x6e);
    expect(unshiftedCodepoint(keyEvent({ code: "Digit2", key: "@", shiftKey: true }), null)).toBe(0x32);
    expect(unshiftedCodepoint(keyEvent({ code: "Space", key: " " }), null)).toBe(0x20);
  });

  it("uses the key's character without Shift, and nothing for a named key", () => {
    expect(unshiftedCodepoint(keyEvent({ code: "Slash", key: "/" }), null)).toBe(0x2f);
    expect(unshiftedCodepoint(keyEvent({ code: "Slash", key: "?", shiftKey: true }), null)).toBe(0);
    expect(unshiftedCodepoint(keyEvent({ code: "Enter", key: "Enter" }), null)).toBe(0);
  });
});

describe("toRexKey", () => {
  const sides = new ModifierSides();

  it("sends a letter with its text", () => {
    expect(toRexKey(keyEvent({ code: "KeyA", key: "a" }), "press", sides, null)).toEqual({
      key: "key_a",
      mods: "",
      consumed_mods: "",
      text: "a",
      unshifted_codepoint: 0x61,
      composing: false,
      action: "press",
    });
  });

  it("marks Shift consumed when it changed the character", () => {
    const key = toRexKey(keyEvent({ code: "KeyA", key: "A", shiftKey: true }), "press", sides, null);
    expect(key).toMatchObject({ mods: "shift", consumed_mods: "shift", text: "A", unshifted_codepoint: 0x61 });
  });

  it("sends a chord with no text, so Rex and the program see the keys", () => {
    const key = toRexKey(keyEvent({ code: "KeyC", key: "c", ctrlKey: true }), "press", sides, null);
    expect(key).toMatchObject({ key: "key_c", mods: "ctrl", consumed_mods: "", text: "", unshifted_codepoint: 0x63 });
  });

  it("orders the modifiers as Rex does and adds the locks", () => {
    const event = keyEvent({ code: "KeyX", key: "x", ctrlKey: true, altKey: true, shiftKey: true, metaKey: true }, [
      "CapsLock",
      "NumLock",
    ]);
    expect(toRexKey(event, "press", sides, null).mods).toBe("shift+ctrl+alt+super+caps_lock+num_lock");
  });

  it("reads AltGr as Ctrl and Alt, consumed by the character it typed", () => {
    const event = keyEvent({ code: "KeyQ", key: "@", ctrlKey: true, altKey: true }, ["AltGraph"]);
    expect(toRexKey(event, "press", sides, null)).toMatchObject({
      mods: "ctrl+alt",
      consumed_mods: "ctrl+alt",
      text: "@",
    });
  });

  it("adds the side of a right-hand modifier that is down", () => {
    const right = new ModifierSides();
    right.note("ControlRight", true);
    const key = toRexKey(keyEvent({ code: "KeyB", key: "b", ctrlKey: true }), "press", right, null);
    expect(key.mods).toBe("ctrl+ctrl_side");
    right.note("ControlRight", false);
    expect(right.has("ctrl_side")).toBe(false);
  });

  it("sends a release with no text", () => {
    expect(toRexKey(keyEvent({ code: "KeyA", key: "a" }), "release", sides, null)).toMatchObject({
      text: "",
      action: "release",
    });
  });

  it("sends a named key with no text", () => {
    expect(toRexKey(keyEvent({ code: "Enter", key: "Enter" }), "press", sides, null)).toMatchObject({
      key: "enter",
      text: "",
      unshifted_codepoint: 0,
    });
  });
});
