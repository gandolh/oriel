import type { MouseButton, MouseMod, RexKey, ViewerClientMessage } from "@oriel/shared";
import type { SizeKeeper } from "./sizes";

type MouseMessage = Extract<ViewerClientMessage, { type: "mouse" }>;

/** What a program asked for, as xterm.js reads it from the program's output (`term.modes.mouseTrackingMode`). */
export type Tracking = "none" | "x10" | "vt200" | "drag" | "any";

export interface PointerEventLike {
  clientX: number;
  clientY: number;
  button: number;
  buttons: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

export interface WheelEventLike extends PointerEventLike {
  deltaY: number;
  deltaMode: number;
}

/** Where the terminal's cells are drawn on the page, in CSS pixels. */
export interface ScreenBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Cell {
  x: number;
  y: number;
}

/** What the mouse needs from the terminal on the page. */
export interface MouseTarget {
  send(message: ViewerClientMessage): boolean;
  tracking(): Tracking;
  alternate(): boolean;
  size(): { cols: number; rows: number };
  screen(): ScreenBox | null;
}

/** Where a wheel event goes: Rex's program, arrow keys, the page's own history, or the browser (Ctrl zooms). */
export type WheelRoute = "program" | "arrows" | "page" | "browser";

export const MOVES_PER_SECOND = 60;
export const ARROWS_PER_NOTCH = 3;
const MAX_NOTCHES = 5;
const NOTCH_PIXELS = 100;
const NOTCH_LINES = 3;
const TRACKPAD_PIXELS = 50;
const DOM_DELTA_LINE = 1;
const DOM_DELTA_PAGE = 2;

const BUTTON_NAMES: Record<number, MouseButton> = { 0: "left", 1: "middle", 2: "right" };
const HELD_BITS: Array<[number, MouseButton]> = [
  [1, "left"],
  [4, "middle"],
  [2, "right"],
];

/** `MouseEvent.button` as a button the program can be told about; back, forward and the rest are null. */
export function buttonOf(button: number): MouseButton | null {
  return BUTTON_NAMES[button] ?? null;
}

/** `MouseEvent.buttons`, the buttons held, as names. */
export function heldButtons(buttons: number): MouseButton[] {
  return HELD_BITS.filter(([bit]) => (buttons & bit) !== 0).map(([, name]) => name);
}

export function mouseMods(event: PointerEventLike): MouseMod[] {
  const mods: MouseMod[] = [];
  if (event.shiftKey) mods.push("shift");
  if (event.ctrlKey) mods.push("ctrl");
  if (event.altKey) mods.push("alt");
  if (event.metaKey) mods.push("super");
  return mods;
}

/** The cell under the pointer, moved to the screen's edge when the pointer is outside it. */
export function cellAt(point: { clientX: number; clientY: number }, box: ScreenBox, cols: number, rows: number): Cell {
  const column = Math.floor(((point.clientX - box.left) * cols) / box.width);
  const row = Math.floor(((point.clientY - box.top) * rows) / box.height);
  return { x: Math.min(Math.max(column, 0), cols - 1), y: Math.min(Math.max(row, 0), rows - 1) };
}

function inside(point: { clientX: number; clientY: number }, box: ScreenBox): boolean {
  const x = point.clientX - box.left;
  const y = point.clientY - box.top;
  return x >= 0 && y >= 0 && x < box.width && y < box.height;
}

/**
 * Who gets the wheel, as in Windows Terminal: the program while it asks for the mouse; arrow keys in a full-screen
 * program that doesn't; the page's own history otherwise. Shift leaves it to the page, Ctrl to the browser's zoom.
 */
export function wheelRoute(event: WheelEventLike, tracking: Tracking, alternate: boolean): WheelRoute {
  if (event.ctrlKey) return "browser";
  if (event.shiftKey) return "page";
  if (tracking !== "none") return "program";
  return alternate ? "arrows" : "page";
}

/**
 * The wheel's notches, from a wheel event's delta. A mouse wheel's notch is about 100 pixels in Chrome and 3
 * lines in Firefox, and every such event counts as one notch at least; a trackpad's small pixel deltas add up.
 */
export class WheelNotches {
  private partial = 0;

  take(event: WheelEventLike, rows: number): number {
    if (event.deltaY === 0) return 0;
    const sign = Math.sign(event.deltaY);
    if (Math.sign(this.partial) !== sign) this.partial = 0;
    let notches: number;
    if (event.deltaMode === DOM_DELTA_LINE) {
      notches = event.deltaY / NOTCH_LINES;
    } else if (event.deltaMode === DOM_DELTA_PAGE) {
      notches = (event.deltaY * rows) / NOTCH_LINES;
    } else if (Math.abs(event.deltaY) < TRACKPAD_PIXELS) {
      this.partial += event.deltaY / NOTCH_PIXELS;
      const whole = Math.trunc(this.partial);
      if (whole === 0) return 0;
      this.partial -= whole;
      return whole;
    } else {
      notches = event.deltaY / NOTCH_PIXELS;
    }
    this.partial = 0;
    return sign * Math.min(Math.max(Math.round(Math.abs(notches)), 1), MAX_NOTCHES);
  }
}

/**
 * At most 60 moves a second, and one per cell: a move inside the gap waits, and a newer one replaces it, so the
 * program always hears where the pointer ended up.
 */
export class MoveLimiter {
  private readonly send: (message: MouseMessage) => void;
  private lastAt = -Infinity;
  private lastPlace: string | null = null;
  private waiting: MouseMessage | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(send: (message: MouseMessage) => void) {
    this.send = send;
  }

  offer(move: MouseMessage): void {
    if (placeOf(move) === this.lastPlace) {
      this.waiting = null;
      return;
    }
    const wait = this.lastAt + 1000 / MOVES_PER_SECOND - Date.now();
    if (wait <= 0) {
      this.forward(move);
      return;
    }
    this.waiting = move;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      const next = this.waiting;
      this.waiting = null;
      if (next) this.forward(next);
    }, Math.ceil(wait));
  }

  /** A press or release went out at this cell: a waiting move is stale, and a move to the same cell says nothing. */
  settle(message: MouseMessage): void {
    this.waiting = null;
    this.lastPlace = placeOf(message);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.waiting = null;
  }

  private forward(move: MouseMessage): void {
    this.lastAt = Date.now();
    this.lastPlace = placeOf(move);
    this.send(move);
  }
}

function placeOf(message: MouseMessage): string {
  return `${message.x},${message.y},${message.buttons.join("+")}`;
}

function arrow(key: "arrow_up" | "arrow_down", action: "press" | "release"): RexKey {
  return { key, mods: "", consumed_mods: "", text: "", unshifted_codepoint: 0, composing: false, action };
}

/**
 * The mouse in the terminal, as in Windows Terminal: clicks, drags and the wheel go to the program while it asks
 * for the mouse; with Shift held, or when no program asks, xterm.js selects text. Who owns a drag is settled at
 * its press. A click sent to the program claims the block as a key does; scrolling and selecting never claim.
 */
export class TerminalMouse {
  private readonly target: MouseTarget;
  private readonly sizes: SizeKeeper;
  private readonly moves: MoveLimiter;
  private readonly notches = new WheelNotches();
  private readonly held = new Set<MouseButton>();
  private menuToProgram = false;

  constructor(target: MouseTarget, sizes: SizeKeeper) {
    this.target = target;
    this.sizes = sizes;
    this.moves = new MoveLimiter((move) => this.target.send(move));
  }

  /** A button went down over the terminal. True when it went to the program, false when it is the page's. */
  down(event: PointerEventLike): boolean {
    const button = buttonOf(event.button);
    for (const name of this.held) if (!heldButtons(event.buttons).includes(name)) this.held.delete(name);
    if (event.button === 2) this.menuToProgram = false;
    const toProgram = this.held.size > 0 || (this.target.tracking() !== "none" && !event.shiftKey);
    const cell = toProgram ? this.cell(event) : null;
    if (!button || !cell) return false;
    if (button === "right") this.menuToProgram = true;
    const claim = this.sizes.beforeTyping();
    if (claim) this.target.send(claim);
    this.held.add(button);
    this.sendButton("press", button, event, cell);
    return true;
  }

  /** A button came up anywhere on the page. True when its press went to the program. */
  up(event: PointerEventLike): boolean {
    const button = buttonOf(event.button);
    if (!button || !this.held.delete(button)) return false;
    const cell = this.cell(event);
    if (cell) this.sendButton("release", button, event, cell);
    return true;
  }

  /** The pointer moved anywhere on the page: a drag the program owns, or any motion over it if it asks for that. */
  move(event: PointerEventLike): void {
    const tracking = this.target.tracking();
    const box = this.target.screen();
    if (!box) return;
    const dragging = this.held.size > 0;
    if (dragging ? tracking !== "drag" && tracking !== "any" : tracking !== "any" || event.shiftKey) return;
    if (!dragging && !inside(event, box)) return;
    const { cols, rows } = this.target.size();
    const cell = cellAt(event, box, cols, rows);
    const buttons = dragging ? heldButtons(event.buttons).filter((name) => this.held.has(name)) : [];
    this.moves.offer({ type: "mouse", action: "motion", buttons, ...cell, mods: mouseMods(event) });
  }

  /** A wheel event over the terminal: sends what goes to Rex and says where it went, for the caller to act on. */
  wheel(event: WheelEventLike): WheelRoute {
    const route = wheelRoute(event, this.target.tracking(), this.target.alternate());
    if (route !== "program" && route !== "arrows") return route;
    const notches = this.notches.take(event, this.target.size().rows);
    if (notches === 0) return route;
    if (route === "arrows") {
      const key = notches < 0 ? "arrow_up" : "arrow_down";
      for (let n = 0; n < Math.abs(notches) * ARROWS_PER_NOTCH; n += 1) {
        this.target.send({ type: "key", key: arrow(key, "press") });
        this.target.send({ type: "key", key: arrow(key, "release") });
      }
      return route;
    }
    const cell = this.cell(event);
    if (!cell) return route;
    const direction = notches < 0 ? "up" : "down";
    for (let n = 0; n < Math.abs(notches); n += 1) {
      this.target.send({ type: "wheel", direction, ...cell, mods: mouseMods(event) });
    }
    return route;
  }

  /** The browser's menu stays shut after a right click the program got. */
  menuBelongsToProgram(): boolean {
    return this.menuToProgram;
  }

  /** The terminal is going away: nothing more is sent. */
  stop(): void {
    this.moves.stop();
    this.held.clear();
  }

  private cell(event: PointerEventLike): Cell | null {
    const box = this.target.screen();
    if (!box || box.width <= 0 || box.height <= 0) return null;
    const { cols, rows } = this.target.size();
    return cellAt(event, box, cols, rows);
  }

  private sendButton(action: "press" | "release", button: MouseButton, event: PointerEventLike, cell: Cell): void {
    const message: MouseMessage = {
      type: "mouse",
      action,
      button,
      buttons: heldButtons(event.buttons),
      ...cell,
      mods: mouseMods(event),
    };
    this.moves.settle(message);
    this.target.send(message);
  }
}
