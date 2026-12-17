import { describe, expect, it } from "vitest";
import { boxKeyAction, type BoxKeyEvent, type Caret } from "./keys";

function key(init: Partial<BoxKeyEvent> & { key: string }): BoxKeyEvent {
  return { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, keyCode: 0, ...init };
}

const middle: Caret = { onFirstLine: false, onLastLine: false };
const oneLine: Caret = { onFirstLine: true, onLastLine: true };

describe("boxKeyAction", () => {
  it("sends on Enter, and leaves Shift+Enter to the textarea, which adds a line", () => {
    expect(boxKeyAction(key({ key: "Enter", keyCode: 13 }), oneLine)).toBe("send");
    expect(boxKeyAction(key({ key: "Enter", keyCode: 13, shiftKey: true }), oneLine)).toBeNull();
  });

  it("holds an Enter that ends a composition, sending nothing", () => {
    expect(boxKeyAction(key({ key: "Enter", isComposing: true }), oneLine)).toBe("hold");
    // Safari's late Enter: the composition has ended, but the key still says 229.
    expect(boxKeyAction(key({ key: "Enter", keyCode: 229 }), oneLine)).toBe("hold");
  });

  it("walks the history with Up on the first line and Down on the last", () => {
    expect(boxKeyAction(key({ key: "ArrowUp" }), { onFirstLine: true, onLastLine: false })).toBe("older");
    expect(boxKeyAction(key({ key: "ArrowDown" }), { onFirstLine: false, onLastLine: true })).toBe("newer");
  });

  it("leaves Up and Down inside the text to the textarea", () => {
    expect(boxKeyAction(key({ key: "ArrowUp" }), middle)).toBeNull();
    expect(boxKeyAction(key({ key: "ArrowDown" }), middle)).toBeNull();
    expect(boxKeyAction(key({ key: "ArrowUp", shiftKey: true }), oneLine)).toBeNull();
  });

  it("gives focus back to the terminal on Escape", () => {
    expect(boxKeyAction(key({ key: "Escape" }), middle)).toBe("terminal");
  });

  it("leaves Up, Down and Escape to an input method while it composes", () => {
    expect(boxKeyAction(key({ key: "ArrowUp", isComposing: true }), oneLine)).toBeNull();
    expect(boxKeyAction(key({ key: "ArrowDown", keyCode: 229 }), oneLine)).toBeNull();
    expect(boxKeyAction(key({ key: "Escape", isComposing: true }), oneLine)).toBeNull();
  });
});
