// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MessageBox, MessageBoxSwitch, useMessageBoxShown, type MessageTarget } from ".";

interface FakeTerminal extends MessageTarget {
  submitted: string[];
  focused: number;
  connected: boolean;
  showAlternate(alternate: boolean): void;
}

/** A terminal that records what the box submits, and whose screen the test switches. */
function fakeTerminal(): FakeTerminal {
  const listeners = new Set<(alternate: boolean) => void>();
  let alternate = false;
  const terminal: FakeTerminal = {
    submitted: [],
    focused: 0,
    connected: true,
    submit: (text) => {
      if (!terminal.connected) return false;
      terminal.submitted.push(text);
      return true;
    },
    focus: () => {
      terminal.focused += 1;
    },
    alternate: () => alternate,
    onAlternateChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    showAlternate: (next) => {
      alternate = next;
      act(() => {
        for (const listener of listeners) listener(next);
      });
    },
  };
  return terminal;
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message to the terminal" });

let terminal: FakeTerminal;
let sessionCount = 0;
let session: string;

describe("the message box", () => {
  beforeEach(() => {
    terminal = fakeTerminal();
    sessionCount += 1;
    session = `session-${sessionCount}`;
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(cleanup);

  it("sends the text on Enter, once, and empties itself", async () => {
    render(<MessageBox sessionId={session} target={terminal} />);
    await userEvent.type(box(), "echo hello{Enter}");
    expect(terminal.submitted).toEqual(["echo hello"]);
    expect(box().value).toBe("");
  });

  it("adds a line on Shift+Enter and sends both lines together", async () => {
    render(<MessageBox sessionId={session} target={terminal} />);
    await userEvent.type(box(), "one{Shift>}{Enter}{/Shift}two");
    expect(box().value).toBe("one\ntwo");
    expect(terminal.submitted).toEqual([]);
    await userEvent.keyboard("{Enter}");
    expect(terminal.submitted).toEqual(["one\ntwo"]);
  });

  it("doesn't send on an Enter that ends a composition", async () => {
    render(<MessageBox sessionId={session} target={terminal} />);
    await userEvent.type(box(), "nihon");
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });
    expect(terminal.submitted).toEqual([]);
    expect(box().value).toBe("nihon");
  });

  it("sends nothing for empty text", async () => {
    render(<MessageBox sessionId={session} target={terminal} />);
    await userEvent.type(box(), "{Enter}");
    expect(terminal.submitted).toEqual([]);
  });

  it("refuses text over 32 KiB with a message, keeping it whole", async () => {
    render(<MessageBox sessionId={session} target={terminal} />);
    const text = "a".repeat(32 * 1024 + 1);
    fireEvent.change(box(), { target: { value: text } });
    box().focus();
    await userEvent.keyboard("{Enter}");
    expect(terminal.submitted).toEqual([]);
    expect(box().value).toBe(text);
    expect(screen.getByText(/Not sent: the text is 32\.1 KiB/)).toBeDefined();
  });

  it("keeps the text when the terminal isn't connected", async () => {
    terminal.connected = false;
    render(<MessageBox sessionId={session} target={terminal} />);
    await userEvent.type(box(), "make{Enter}");
    expect(box().value).toBe("make");
    expect(screen.getByText("Not sent: the terminal isn't connected.")).toBeDefined();
    await userEvent.keyboard("{Escape}");
    terminal.connected = true;
    box().focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(box().value).toBe("make");
  });

  it("gives focus back to the terminal on Escape", async () => {
    render(<MessageBox sessionId={session} target={terminal} />);
    await userEvent.type(box(), "ls{Escape}");
    expect(terminal.focused).toBe(1);
    expect(terminal.submitted).toEqual([]);
  });

  it("is disabled while a full-screen program that reports no status has the block, and hands it the focus", async () => {
    render(<MessageBox sessionId={session} target={terminal} />);
    await userEvent.type(box(), "less notes.txt");
    terminal.showAlternate(true);
    expect(box().disabled).toBe(true);
    expect(screen.getByText(/takes keys directly/)).toBeDefined();
    expect(terminal.focused).toBe(1);
    terminal.showAlternate(false);
    expect(box().disabled).toBe(false);
    expect(box().value).toBe("less notes.txt");
  });

  it("stays enabled on the alternate screen when the program reports its status", () => {
    render(<MessageBox sessionId={session} target={terminal} statusReported />);
    terminal.showAlternate(true);
    expect(box().disabled).toBe(false);
  });

  it("is disabled at once on a terminal already showing its alternate screen", () => {
    terminal.showAlternate(true);
    render(<MessageBox sessionId={session} target={terminal} />);
    expect(box().disabled).toBe(true);
  });

  it("walks the texts sent to its session with Up and Down, back to the draft", async () => {
    const { rerender } = render(<MessageBox key={session} sessionId={session} target={terminal} />);
    await userEvent.type(box(), "one{Enter}two{Enter}draft");
    await userEvent.keyboard("{ArrowUp}");
    expect(box().value).toBe("two");
    await userEvent.keyboard("{ArrowUp}");
    expect(box().value).toBe("one");
    await userEvent.keyboard("{ArrowDown}");
    expect(box().value).toBe("two");
    await userEvent.keyboard("{ArrowDown}");
    expect(box().value).toBe("draft");

    rerender(<MessageBox key="other" sessionId={`${session}-other`} target={terminal} />);
    box().focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(box().value).toBe("");

    rerender(<MessageBox key={session} sessionId={session} target={terminal} />);
    box().focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(box().value).toBe("two");
  });
});

function Page({ target }: { target: MessageTarget }) {
  const [shown, setShown] = useMessageBoxShown();
  return (
    <>
      <MessageBoxSwitch shown={shown} onShownChange={setShown} />
      {shown && <MessageBox sessionId="switched" target={target} />}
    </>
  );
}

describe("the message box's off switch", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(cleanup);

  it("hides the box, and the next visit remembers it", async () => {
    const first = render(<Page target={fakeTerminal()} />);
    expect(screen.getByRole("switch", { name: "Message box" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("switch", { name: "Message box" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    first.unmount();

    render(<Page target={fakeTerminal()} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("switch", { name: "Message box" }).getAttribute("aria-checked")).toBe("false");
  });

  it("is the only thing the page stores: no sent text, no draft", async () => {
    render(<Page target={fakeTerminal()} />);
    await userEvent.type(box(), "sudo -v{Enter}hunter2{Enter}half a draft");
    await userEvent.click(screen.getByRole("switch", { name: "Message box" }));
    await userEvent.click(screen.getByRole("switch", { name: "Message box" }));
    expect(Object.keys(localStorage)).toEqual(["oriel.messageBox"]);
    expect(localStorage.getItem("oriel.messageBox")).toBe("shown");
    expect(sessionStorage.length).toBe(0);
  });
});
