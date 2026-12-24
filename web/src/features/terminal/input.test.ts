import type { ViewerClientMessage } from "@oriel/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TerminalInput, type InputTarget } from "./input";
import type { KeyEventLike } from "./keys";
import { SizeKeeper } from "./sizes";

function keyEvent(init: Partial<KeyEventLike> & { code: string; key: string }) {
  return {
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    getModifierState: () => false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    ...init,
  };
}

function pasteEvent(text: string | null) {
  return {
    clipboardData: text === null ? null : { getData: (format: string) => (format === "text/plain" ? text : "") },
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  };
}

let sent: ViewerClientMessage[];
let selected: string;
let target: InputTarget & { copied: string[]; scrolled: number; refusals: string[] };
let sizes: SizeKeeper;
let input: TerminalInput;

describe("TerminalInput", () => {
  beforeEach(() => {
    sent = [];
    selected = "";
    target = {
      copied: [],
      scrolled: 0,
      refusals: [],
      refused: (reason) => target.refusals.push(reason),
      send: (message) => sent.push(message) > 0,
      selection: () => selected,
      clearSelection: () => {
        selected = "";
      },
      copy: (text) => target.copied.push(text),
      scrollToBottom: () => {
        target.scrolled += 1;
      },
    };
    sizes = new SizeKeeper();
    input = new TerminalInput(target, sizes);
  });

  it("sends a key, keeps it from xterm.js and the browser, and scrolls to the bottom", () => {
    const event = keyEvent({ code: "KeyA", key: "a" });
    input.keyDown(event);
    expect(sent).toMatchObject([{ type: "key", key: { key: "key_a", text: "a", action: "press" } }]);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(target.scrolled).toBe(1);
  });

  it("doesn't scroll for a modifier on its own", () => {
    input.keyDown(keyEvent({ code: "ShiftLeft", key: "Shift", shiftKey: true }));
    expect(sent).toHaveLength(1);
    expect(target.scrolled).toBe(0);
  });

  it("claims the block before the first key when the sizes differ, then not again", () => {
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 120, rows: 40 });
    input.keyDown(keyEvent({ code: "KeyA", key: "a" }));
    input.keyDown(keyEvent({ code: "KeyB", key: "b" }));
    expect(sent.map((message) => message.type)).toEqual(["resize", "key", "key"]);
    expect(sent[0]).toEqual({ type: "resize", cols: 120, rows: 40, claim: true });
  });

  it("doesn't claim when the sizes match", () => {
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 80, rows: 24 });
    input.keyDown(keyEvent({ code: "KeyA", key: "a" }));
    expect(sent.map((message) => message.type)).toEqual(["key"]);
  });

  it("copies the selection on Ctrl+C and clears it, sending nothing", () => {
    selected = "hello";
    const event = keyEvent({ code: "KeyC", key: "c", ctrlKey: true });
    input.keyDown(event);
    expect(target.copied).toEqual(["hello"]);
    expect(selected).toBe("");
    expect(sent).toEqual([]);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("sends Ctrl+C as a key when nothing is selected", () => {
    input.keyDown(keyEvent({ code: "KeyC", key: "c", ctrlKey: true }));
    expect(target.copied).toEqual([]);
    expect(sent).toMatchObject([{ type: "key", key: { key: "key_c", mods: "ctrl", text: "" } }]);
  });

  it("lets the browser paste on Ctrl+V, keeping the key from xterm.js", () => {
    const event = keyEvent({ code: "KeyV", key: "v", ctrlKey: true });
    input.keyDown(event);
    expect(sent).toEqual([]);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("sends the paste event's text as a paste, claiming first", () => {
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 100, rows: 24 });
    const event = pasteEvent("ls -la\n");
    input.paste(event);
    expect(sent).toEqual([
      { type: "resize", cols: 100, rows: 24, claim: true },
      { type: "paste", text: "ls -la\n" },
    ]);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("sends a paste of exactly 32 KiB", () => {
    input.paste(pasteEvent("a".repeat(32 * 1024)));
    expect(sent).toHaveLength(1);
    expect(target.refusals).toEqual([]);
  });

  it("refuses one byte more: nothing is sent, nothing claimed, nothing scrolled, and the reason is reported", () => {
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 100, rows: 24 });
    const event = pasteEvent("a".repeat(32 * 1024 + 1));
    input.paste(event);
    expect(sent).toEqual([]);
    expect(target.scrolled).toBe(0);
    expect(target.refusals).toEqual(["Not sent: the text is 32.1 KiB, and Oriel sends at most 32 KiB at once."]);
    expect(event.preventDefault).toHaveBeenCalled();
    input.paste(pasteEvent("ls"));
    expect(sent.map((message) => message.type)).toEqual(["resize", "paste"]);
  });

  it("refuses a text within 32 KiB whose escaped message passes 64 KiB", () => {
    // 32,768 backslashes are 32 KiB of text, and each is two bytes in the JSON: 65,536 plus 26 for the rest.
    input.paste(pasteEvent("\\".repeat(32 * 1024)));
    expect(sent).toEqual([]);
    expect(target.refusals).toHaveLength(1);
    expect(target.refusals[0]).toContain("on its way, over the 64 KiB limit");
  });

  it("submits text as one paste, then Enter pressed and released, and scrolls to the bottom", () => {
    expect(input.submit("echo one\necho two")).toBe(true);
    expect(sent).toEqual([
      { type: "paste", text: "echo one\necho two" },
      {
        type: "key",
        key: {
          key: "enter",
          mods: "",
          consumed_mods: "",
          text: "",
          unshifted_codepoint: 0,
          composing: false,
          action: "press",
        },
      },
      {
        type: "key",
        key: {
          key: "enter",
          mods: "",
          consumed_mods: "",
          text: "",
          unshifted_codepoint: 0,
          composing: false,
          action: "release",
        },
      },
    ]);
    expect(target.scrolled).toBe(1);
  });

  it("claims the block before submitting only when the sizes differ", () => {
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 80, rows: 24 });
    input.submit("ls");
    expect(sent.map((message) => message.type)).toEqual(["paste", "key", "key"]);
    sent = [];
    sizes.setFitted({ cols: 80, rows: 30 });
    input.submit("ls");
    expect(sent[0]).toEqual({ type: "resize", cols: 80, rows: 30, claim: true });
    expect(sent.map((message) => message.type)).toEqual(["resize", "paste", "key", "key"]);
  });

  it("sends no Enter when the paste didn't go, and says so", () => {
    target.send = (message) => {
      sent.push(message);
      return false;
    };
    expect(input.submit("ls")).toBe(false);
    expect(sent).toEqual([{ type: "paste", text: "ls" }]);
    expect(target.scrolled).toBe(0);
  });

  it("sends nothing for an empty paste", () => {
    input.paste(pasteEvent(""));
    input.paste(pasteEvent(null));
    expect(sent).toEqual([]);
  });

  it("leaves a composition to xterm.js and sends its text when done", () => {
    const event = keyEvent({ code: "KeyA", key: "Process" });
    input.keyDown(event);
    expect(event.stopPropagation).not.toHaveBeenCalled();
    input.composed("日本");
    input.composed("");
    expect(sent).toEqual([{ type: "input", data: "日本" }]);
  });

  it("sends composed text of exactly 32 KiB", () => {
    input.composed("a".repeat(32 * 1024));
    expect(sent.map((message) => message.type)).toEqual(["input"]);
    expect(target.refusals).toEqual([]);
  });

  it("refuses composed text of one byte more: nothing is sent or claimed, and the reason is reported", () => {
    sizes.setBlock({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 100, rows: 24 });
    input.composed("a".repeat(32 * 1024 + 1));
    expect(sent).toEqual([]);
    expect(target.refusals).toEqual(["Not sent: the text is 32.1 KiB, and Oriel sends at most 32 KiB at once."]);
    input.composed("日本");
    expect(sent).toEqual([
      { type: "resize", cols: 100, rows: 24, claim: true },
      { type: "input", data: "日本" },
    ]);
  });

  it("releases a key it pressed, and forgets the pressed keys when focus leaves", () => {
    input.keyDown(keyEvent({ code: "KeyA", key: "a" }));
    input.keyUp(keyEvent({ code: "KeyA", key: "a" }));
    input.keyDown(keyEvent({ code: "KeyB", key: "b" }));
    input.focus(false);
    input.keyUp(keyEvent({ code: "KeyB", key: "b" }));
    input.focus(true);
    expect(sent.map((message) => (message.type === "key" ? message.key.action : message.type))).toEqual([
      "press",
      "release",
      "press",
      "focus",
      "focus",
    ]);
    expect(sent.slice(3)).toEqual([
      { type: "focus", action: "out" },
      { type: "focus", action: "in" },
    ]);
  });

  it.each(["a\r\nb", "a\rb"])("sends a paste of %j with plain line ends", (text) => {
    input.paste(pasteEvent(text));
    expect(sent).toEqual([{ type: "paste", text: "a\nb" }]);
  });

  it("measures a paste after its line ends change", () => {
    input.paste(pasteEvent(`${"a".repeat(32 * 1024 - 1)}\r\n`));
    expect(sent.map((message) => message.type)).toEqual(["paste"]);
    expect(target.refusals).toEqual([]);
  });
});
