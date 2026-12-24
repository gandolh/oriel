// @vitest-environment jsdom
import type { ViewerClientMessage } from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TerminalInput } from "./input";
import { SizeKeeper } from "./sizes";
import { listenToTyping, sayFocusAtFirstSnapshot } from "./typing";
import { ViewerConnection, type SocketLike } from "./viewer-connection";

let sent: ViewerClientMessage[];
let input: TerminalInput;
let pane: HTMLDivElement;
let textarea: HTMLTextAreaElement;
let stop: () => void;

function key(type: "keydown" | "keyup") {
  textarea.dispatchEvent(new KeyboardEvent(type, { code: "KeyA", key: "a", bubbles: true, cancelable: true }));
}

function paste(text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  textarea.dispatchEvent(event);
}

function composition(type: "compositionstart" | "compositionend", data = "") {
  textarea.dispatchEvent(new CompositionEvent(type, { data, bubbles: true }));
}

function inserted(data: string, init: InputEventInit = {}) {
  textarea.value += data;
  textarea.dispatchEvent(new InputEvent("input", { data, inputType: "insertText", bubbles: true, ...init }));
}

beforeEach(() => {
  sent = [];
  input = new TerminalInput(
    {
      send: (message) => sent.push(message) > 0,
      selection: () => "",
      clearSelection: () => {},
      copy: () => {},
      refused: () => {},
      scrollToBottom: () => {},
    },
    new SizeKeeper(),
  );
  pane = document.createElement("div");
  textarea = document.createElement("textarea");
  pane.append(textarea);
  document.body.append(pane);
  stop = listenToTyping(pane, input);
});

afterEach(() => {
  stop();
  pane.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("listenToTyping", () => {
  it("sends a key's press and release, and no text", () => {
    key("keydown");
    key("keyup");
    expect(sent).toMatchObject([
      { type: "key", key: { key: "key_a", action: "press" } },
      { type: "key", key: { key: "key_a", action: "release" } },
    ]);
    expect(sent).toHaveLength(2);
  });

  it("sends a paste from the clipboard", () => {
    paste("ls -l");
    expect(sent).toEqual([{ type: "paste", text: "ls -l" }]);
  });

  it("sends a finished composition once, though the browser inserts its text before it ends", () => {
    composition("compositionstart");
    inserted("é");
    expect(sent).toEqual([]);
    expect(textarea.value).toBe("é");
    composition("compositionend", "é");
    expect(sent).toEqual([{ type: "input", data: "é" }]);
  });

  it("leaves an insert the browser marks as composing", () => {
    inserted("n", { isComposing: true });
    expect(sent).toEqual([]);
  });

  it("sends text that comes without a key press and empties the textarea", () => {
    inserted("😀");
    expect(sent).toEqual([{ type: "input", data: "😀" }]);
    expect(textarea.value).toBe("");
  });

  it("sends inserted text again after a composition has ended", () => {
    composition("compositionstart");
    composition("compositionend", "é");
    inserted("x");
    expect(sent.at(-1)).toEqual({ type: "input", data: "x" });
  });

  it("leaves other kinds of input alone", () => {
    inserted("é", { inputType: "insertCompositionText" });
    expect(sent).toEqual([]);
  });

  it("says the terminal's focus and blur", () => {
    textarea.focus();
    textarea.blur();
    expect(sent).toEqual([
      { type: "focus", action: "in" },
      { type: "focus", action: "out" },
    ]);
  });

  it("sends nothing once taken off", () => {
    stop();
    key("keydown");
    paste("x");
    composition("compositionend", "y");
    inserted("z");
    textarea.focus();
    textarea.blur();
    expect(sent).toEqual([]);
  });
});

class FakeSocket implements SocketLike {
  binaryType: BinaryType = "blob";
  readyState = 0;
  said: unknown[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;

  send(data: string): void {
    this.said.push(JSON.parse(data));
  }

  close(): void {}

  snapshot(): void {
    this.readyState = 1;
    const data = JSON.stringify({
      type: "snapshot",
      cols: 80,
      rows: 24,
      epoch: 1,
      data: "",
      theme: null,
      exitCode: null,
    });
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  drop(): void {
    this.readyState = 3;
    this.onclose?.(new CloseEvent("close", { code: 1006 }));
  }
}

/** A connection whose focus messages go where the input's would. */
function connected() {
  const sockets: FakeSocket[] = [];
  const focus = sayFocusAtFirstSnapshot(
    pane,
    new TerminalInput(
      {
        send: (message) => connection.send(message),
        selection: () => "",
        clearSelection: () => {},
        copy: () => {},
        refused: () => {},
        scrollToBottom: () => {},
      },
      new SizeKeeper(),
    ),
  );
  const connection: ViewerConnection = new ViewerConnection({
    url: "ws://oriel.invalid/viewer",
    protocols: () => [],
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    events: {
      status: focus.status,
      snapshot: focus.snapshot,
      bytes: () => {},
      resize: () => {},
      theme: () => {},
      exited: () => {},
      error: () => {},
    },
  });
  connection.start();
  return { sockets, connection };
}

const FOCUS_IN = { type: "focus", action: "in" };

describe("sayFocusAtFirstSnapshot", () => {
  beforeEach(() => {
    stop();
    vi.useFakeTimers();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    textarea.focus();
  });

  it("says the focus once per socket, and again after a reconnect", () => {
    const { sockets, connection } = connected();
    sockets[0]?.snapshot();
    sockets[0]?.snapshot();
    expect(sockets[0]?.said).toEqual([FOCUS_IN]);

    sockets[0]?.drop();
    vi.advanceTimersByTime(1000);
    sockets[1]?.snapshot();
    expect(sockets[1]?.said).toEqual([FOCUS_IN]);
    connection.stop();
  });

  it("says nothing for a page in the background", () => {
    vi.mocked(document.hasFocus).mockReturnValue(false);
    const { sockets, connection } = connected();
    sockets[0]?.snapshot();
    expect(sockets[0]?.said).toEqual([]);
    connection.stop();
  });

  it("says nothing when something else on the page has the focus", () => {
    const messageBox = document.createElement("textarea");
    document.body.append(messageBox);
    messageBox.focus();
    const { sockets, connection } = connected();
    sockets[0]?.snapshot();
    expect(sockets[0]?.said).toEqual([]);
    connection.stop();
    messageBox.remove();
  });

  it("says nothing when another element inside the pane has the focus", () => {
    const button = document.createElement("button");
    pane.append(button);
    button.focus();
    expect(document.activeElement).toBe(button);
    const { sockets, connection } = connected();
    sockets[0]?.snapshot();
    expect(sockets[0]?.said).toEqual([]);
    connection.stop();
  });
});
