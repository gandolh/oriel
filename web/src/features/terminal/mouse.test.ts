import type { ViewerClientMessage } from "@oriel/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buttonOf,
  cellAt,
  heldButtons,
  mouseMods,
  MoveLimiter,
  TerminalMouse,
  WheelNotches,
  type MouseTarget,
  type PointerEventLike,
  type Tracking,
  type WheelEventLike,
} from "./mouse";
import { SizeKeeper } from "./sizes";

type MouseMessage = Extract<ViewerClientMessage, { type: "mouse" }>;

// 80x24 cells of 10x20 pixels, drawn from (100, 50) to (900, 530).
const BOX = { left: 100, top: 50, width: 800, height: 480 };

function pointer(init: Partial<PointerEventLike> = {}): PointerEventLike {
  return {
    clientX: 100,
    clientY: 50,
    button: 0,
    buttons: 0,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    ...init,
  };
}

function wheel(init: Partial<WheelEventLike> = {}): WheelEventLike {
  return { ...pointer(), deltaY: 100, deltaMode: 0, ...init };
}

describe("the mapping", () => {
  it("names the three buttons and leaves back and forward out", () => {
    expect([0, 1, 2, 3, 4].map(buttonOf)).toEqual(["left", "middle", "right", null, null]);
  });

  it("reads the held buttons from their bits, where 2 is right and 4 is middle", () => {
    expect(heldButtons(0)).toEqual([]);
    expect(heldButtons(1)).toEqual(["left"]);
    expect(heldButtons(2)).toEqual(["right"]);
    expect(heldButtons(4)).toEqual(["middle"]);
    expect(heldButtons(7 | 8)).toEqual(["left", "middle", "right"]);
  });

  it("writes the modifiers in Rex's order, Meta as super", () => {
    expect(mouseMods(pointer())).toEqual([]);
    expect(mouseMods(pointer({ metaKey: true, altKey: true, ctrlKey: true, shiftKey: true }))).toEqual([
      "shift",
      "ctrl",
      "alt",
      "super",
    ]);
  });

  it("finds the cell under the pointer and keeps it on the screen at the edges", () => {
    const at = (clientX: number, clientY: number) => cellAt({ clientX, clientY }, BOX, 80, 24);
    expect(at(100, 50)).toEqual({ x: 0, y: 0 });
    expect(at(109.9, 69.9)).toEqual({ x: 0, y: 0 });
    expect(at(110, 70)).toEqual({ x: 1, y: 1 });
    expect(at(899.9, 529.9)).toEqual({ x: 79, y: 23 });
    expect(at(900, 530)).toEqual({ x: 79, y: 23 });
    expect(at(2000, 1000)).toEqual({ x: 79, y: 23 });
    expect(at(40, -5)).toEqual({ x: 0, y: 0 });
  });
});

describe("the wheel's notches", () => {
  it("counts a mouse wheel's event as one notch at least and caps a huge one", () => {
    const notches = new WheelNotches();
    expect(notches.take(wheel({ deltaY: 100 }), 24)).toBe(1);
    expect(notches.take(wheel({ deltaY: 60 }), 24)).toBe(1);
    expect(notches.take(wheel({ deltaY: -300 }), 24)).toBe(-3);
    expect(notches.take(wheel({ deltaY: 3, deltaMode: 1 }), 24)).toBe(1);
    expect(notches.take(wheel({ deltaY: -1, deltaMode: 1 }), 24)).toBe(-1);
    expect(notches.take(wheel({ deltaY: 1, deltaMode: 2 }), 24)).toBe(5);
    expect(notches.take(wheel({ deltaY: 0 }), 24)).toBe(0);
  });

  it("adds up a trackpad's small deltas and starts again when the direction turns", () => {
    const notches = new WheelNotches();
    expect([20, 20, 20, 20, 20].map((deltaY) => notches.take(wheel({ deltaY }), 24))).toEqual([0, 0, 0, 0, 1]);
    expect([30, 30, -30, -30, -30, -30].map((deltaY) => notches.take(wheel({ deltaY }), 24))).toEqual([
      0, 0, 0, 0, 0, -1,
    ]);
  });
});

describe("the move limit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const move = (x: number): MouseMessage => ({ type: "mouse", action: "motion", buttons: ["left"], x, y: 0, mods: [] });

  it("sends at most 60 moves a second, the newest of those that waited", () => {
    const sent: number[] = [];
    const limiter = new MoveLimiter((m) => sent.push(m.x));
    limiter.offer(move(1));
    limiter.offer(move(2));
    limiter.offer(move(3));
    expect(sent).toEqual([1]);
    vi.advanceTimersByTime(16);
    expect(sent).toEqual([1]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([1, 3]);
    for (let x = 4; x < 200; x += 1) {
      limiter.offer(move(x));
      vi.advanceTimersByTime(1);
    }
    vi.advanceTimersByTime(1000);
    expect(sent.at(-1)).toBe(199);
    expect(sent.length).toBeLessThanOrEqual(2 + Math.ceil((196 * 60) / 1000) + 1);
  });

  it("says nothing for a move within the same cell, and drops a waiting move when a button comes up", () => {
    const sent: number[] = [];
    const limiter = new MoveLimiter((m) => sent.push(m.x));
    limiter.offer(move(1));
    vi.advanceTimersByTime(100);
    limiter.offer(move(1));
    expect(sent).toEqual([1]);
    limiter.offer(move(2));
    limiter.offer(move(3));
    limiter.settle({ type: "mouse", action: "release", button: "left", buttons: [], x: 3, y: 0, mods: [] });
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([1, 2]);
  });
});

describe("TerminalMouse", () => {
  let sent: ViewerClientMessage[];
  let tracking: Tracking;
  let alternate: boolean;
  let sizes: SizeKeeper;
  let mouse: TerminalMouse;

  beforeEach(() => {
    sent = [];
    tracking = "none";
    alternate = false;
    sizes = new SizeKeeper();
    sizes.restart({ cols: 80, rows: 24 });
    sizes.setFitted({ cols: 80, rows: 24 });
    const target: MouseTarget = {
      send: (message) => sent.push(message) > 0,
      tracking: () => tracking,
      alternate: () => alternate,
      size: () => ({ cols: 80, rows: 24 }),
      screen: () => BOX,
    };
    mouse = new TerminalMouse(target, sizes);
  });

  afterEach(() => mouse.stop());

  it("leaves a click to xterm.js's selection when no program asks for the mouse", () => {
    expect(mouse.down(pointer({ buttons: 1 }))).toBe(false);
    mouse.move(pointer({ clientX: 300, buttons: 1 }));
    expect(mouse.up(pointer({ clientX: 300 }))).toBe(false);
    expect(sent).toEqual([]);
  });

  it("leaves a Shift click and drag to the selection while a program asks", () => {
    tracking = "drag";
    expect(mouse.down(pointer({ shiftKey: true, buttons: 1 }))).toBe(false);
    mouse.move(pointer({ clientX: 300, shiftKey: true, buttons: 1 }));
    expect(mouse.up(pointer({ clientX: 300, shiftKey: true }))).toBe(false);
    expect(sent).toEqual([]);
  });

  it("sends a click to the program with its cell and modifiers, and the release outside the screen at its edge", () => {
    tracking = "vt200";
    expect(mouse.down(pointer({ clientX: 215, clientY: 95, button: 2, buttons: 2, ctrlKey: true }))).toBe(true);
    expect(mouse.up(pointer({ clientX: 5000, clientY: -40, button: 2, buttons: 0 }))).toBe(true);
    expect(sent).toEqual([
      { type: "mouse", action: "press", button: "right", buttons: ["right"], x: 11, y: 2, mods: ["ctrl"] },
      { type: "mouse", action: "release", button: "right", buttons: [], x: 79, y: 0, mods: [] },
    ]);
    expect(mouse.menuBelongsToProgram()).toBe(true);
  });

  it("claims the block before a click when its size differs from the pane's, and never for the wheel", () => {
    tracking = "vt200";
    sizes.setFitted({ cols: 100, rows: 30 });
    mouse.wheel(wheel());
    expect(sent.map((m) => m.type)).toEqual(["wheel"]);
    mouse.down(pointer({ buttons: 1 }));
    expect(sent.slice(1)).toMatchObject([
      { type: "resize", cols: 100, rows: 30, claim: true },
      { type: "mouse", action: "press" },
    ]);
  });

  it("reports a drag only when the program asks for drags, and keeps the drag after Shift goes down", () => {
    tracking = "vt200";
    mouse.down(pointer({ buttons: 1 }));
    mouse.move(pointer({ clientX: 150, buttons: 1 }));
    mouse.up(pointer({ clientX: 150 }));
    expect(sent.map((m) => (m.type === "mouse" ? m.action : m.type))).toEqual(["press", "release"]);

    sent = [];
    tracking = "drag";
    mouse.down(pointer({ buttons: 1 }));
    mouse.move(pointer({ clientX: 150, shiftKey: true, buttons: 1 }));
    expect(mouse.up(pointer({ clientX: 150, shiftKey: true }))).toBe(true);
    expect(sent).toMatchObject([
      { action: "press", x: 0 },
      { action: "motion", buttons: ["left"], x: 5, mods: ["shift"] },
      { action: "release", x: 5 },
    ]);
  });

  it("reports plain motion over the screen only when the program asks for all motion", () => {
    tracking = "drag";
    mouse.move(pointer({ clientX: 150 }));
    expect(sent).toEqual([]);
    tracking = "any";
    mouse.move(pointer({ clientX: 50 }));
    mouse.move(pointer({ clientX: 150, shiftKey: true }));
    expect(sent).toEqual([]);
    mouse.move(pointer({ clientX: 150, clientY: 70 }));
    expect(sent).toEqual([{ type: "mouse", action: "motion", buttons: [], x: 5, y: 1, mods: [] }]);
  });

  it("sends the wheel to the program one notch at a time while it asks for the mouse", () => {
    tracking = "vt200";
    alternate = true;
    expect(mouse.wheel(wheel({ clientX: 135, clientY: 110, deltaY: -200 }))).toBe("program");
    expect(sent).toEqual([
      { type: "wheel", direction: "up", x: 3, y: 3, mods: [] },
      { type: "wheel", direction: "up", x: 3, y: 3, mods: [] },
    ]);
  });

  it("turns a notch into three arrow keys in a full-screen program that doesn't ask", () => {
    alternate = true;
    expect(mouse.wheel(wheel({ deltaY: 100 }))).toBe("arrows");
    const keys = sent.map((m) => (m.type === "key" ? `${m.key.key} ${m.key.action}` : m.type));
    expect(keys).toEqual([
      "arrow_down press",
      "arrow_down release",
      "arrow_down press",
      "arrow_down release",
      "arrow_down press",
      "arrow_down release",
    ]);
  });

  it("leaves the wheel to the page's history at a prompt, to the page with Shift, and to the browser with Ctrl", () => {
    expect(mouse.wheel(wheel())).toBe("page");
    tracking = "any";
    expect(mouse.wheel(wheel({ shiftKey: true }))).toBe("page");
    expect(mouse.wheel(wheel({ ctrlKey: true }))).toBe("browser");
    expect(sent).toEqual([]);
  });
});
