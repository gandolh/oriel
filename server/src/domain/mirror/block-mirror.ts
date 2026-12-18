import { errorMessage } from "../../lib/errors.js";
import type { ResizeMessage, ThemeMessage } from "../../lib/rex1.js";
import { silentLogger, type RexLogger } from "../rex/types.js";
import { Ghostty, NO_LIMIT, type GhosttyModule, type GhosttyTerminal } from "./ghostty/binding.js";

export const HISTORY_LINES = 5000;
export const RECENT_OUTPUT_BYTES = 4 * 1024 * 1024;
export const OPENING_BUFFER_BYTES = 4 * 1024 * 1024;
/** A block of more cells than this has no copy: at 5000x5000 one instance reached 579 MiB. */
export const MAX_CELLS = 2_000_000;
export const QUIET_MS = 300;
/** The longest unfinished sequence or character a terminal keeps, so a copy can be encoded and a viewer finish it. */
const CONTINUATION_MAX_BYTES = 64 * 1024;
/** A program's APC string; Rex's own rex1 messages never reach the mirror, and this build draws no Kitty pictures. */
const APC_MAX_BYTES = 64 * 1024;
const LEAVE_ALTERNATE_SCREEN = Buffer.from("\x1b[?1049l");
const KITTY_GRAPHICS = Buffer.from("\x1b_G");

export type MirrorState = "opening" | "live" | "too_large";

export interface FormatSource {
  /** Rex's vt redraw of the block: its screen and history as escape sequences. */
  vt(): Promise<string>;
}

export interface MirrorSnapshot {
  cols: number;
  rows: number;
  /** VT that draws the screen and history in a fresh terminal of this size. */
  data: string;
  /** An unfinished sequence or character the program's next bytes complete; sent before them. */
  continuation: Buffer;
  epoch: number;
  position: number;
}

export interface MirrorOutput {
  epoch: number;
  position: number;
  data: Buffer;
}

export interface BlockMirrorOptions {
  ghostty: GhosttyModule;
  format: FormatSource;
  /** Starts the block's stream over with a fresh HELLO; startOver() follows once Rex welcomes it. */
  restart: () => void;
  logger?: RexLogger;
  quietMs?: number;
  historyLines?: number;
  recentOutputBytes?: number;
  openingBufferBytes?: number;
  maxCells?: number;
}

type Op = { kind: "bytes"; data: Buffer } | { kind: "resize"; cols: number; rows: number };
type Reseed = "picture" | "dropped";
type Listener<T> = (value: T) => void;

interface Copy {
  instance: Ghostty;
  terminal: GhosttyTerminal;
}

/**
 * The server's copy of one block's terminal, in its own libghostty-vt instance, decoded from Rex's snapshot and
 * kept by every byte after it. Rex's vt redraw seeds it only when the snapshot doesn't decode, and again at the
 * next quiet moment after a picture, which this build drops and draws the rows after too high.
 */
export class BlockMirror {
  private readonly options: BlockMirrorOptions;
  private readonly log: RexLogger;
  private readonly quietMs: number;
  private readonly openingBufferBytes: number;
  private readonly maxCells: number;
  private state: MirrorState = "opening";
  private copy: Copy | null = null;
  private cols = 80;
  private rows = 24;
  private themeMessage: ThemeMessage | null = null;
  private exit: number | null = null;
  private epoch = 0;
  private position = 0;
  private recent: Array<{ start: number; data: Buffer }> = [];
  private recentBytes = 0;
  private needSeed = false;
  private seeding = false;
  private seedGeneration = 0;
  private restarting = false;
  private pending: Op[] = [];
  private pendingBytes = 0;
  private reseed: Reseed | null = null;
  private lastBytes = Buffer.alloc(0);
  private quietTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  private readonly outputListeners = new Set<Listener<MirrorOutput>>();
  private readonly redrawListeners = new Set<Listener<number>>();
  private readonly stateListeners = new Set<Listener<MirrorState>>();
  private readonly resizeListeners = new Set<Listener<{ cols: number; rows: number }>>();
  private readonly themeListeners = new Set<Listener<ThemeMessage>>();
  private readonly exitListeners = new Set<Listener<number>>();

  constructor(options: BlockMirrorOptions) {
    this.options = options;
    this.log = options.logger ?? silentLogger;
    this.quietMs = options.quietMs ?? QUIET_MS;
    this.openingBufferBytes = options.openingBufferBytes ?? OPENING_BUFFER_BYTES;
    this.maxCells = options.maxCells ?? MAX_CELLS;
  }

  getState(): MirrorState {
    return this.state;
  }

  size(): { cols: number; rows: number } {
    return { cols: this.cols, rows: this.rows };
  }

  theme(): ThemeMessage | null {
    return this.themeMessage;
  }

  exitCode(): number | null {
    return this.exit;
  }

  currentEpoch(): number {
    return this.epoch;
  }

  onOutput(listener: Listener<MirrorOutput>): () => void {
    this.outputListeners.add(listener);
    return () => this.outputListeners.delete(listener);
  }

  onRedraw(listener: Listener<number>): () => void {
    this.redrawListeners.add(listener);
    return () => this.redrawListeners.delete(listener);
  }

  /** Called on every change of state, and while too large, on every change of the block's size. */
  onState(listener: Listener<MirrorState>): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  onResize(listener: Listener<{ cols: number; rows: number }>): () => void {
    this.resizeListeners.add(listener);
    return () => this.resizeListeners.delete(listener);
  }

  onTheme(listener: Listener<ThemeMessage>): () => void {
    this.themeListeners.add(listener);
    return () => this.themeListeners.delete(listener);
  }

  onExit(listener: Listener<number>): () => void {
    this.exitListeners.add(listener);
    return () => this.exitListeners.delete(listener);
  }

  /** A fresh stream: its snapshot comes next. */
  startOver(): void {
    this.cancelSeed();
    this.restarting = false;
    this.epoch += 1;
    this.dropCopy();
    this.setState("opening");
  }

  /** The snapshot ended at Rex's first resize. `snapshot` is null when it was over Oriel's limit. */
  open(message: ResizeMessage, snapshot: Buffer | null): void {
    if (this.disposed || this.restarting) return;
    this.cols = message.cols;
    this.rows = message.rows;
    if (this.tooLarge()) {
      this.enterTooLarge();
      return;
    }
    if (snapshot) {
      try {
        this.install(this.decode(snapshot));
        return;
      } catch (err) {
        this.log.warn(`Rex's snapshot didn't decode (${errorMessage(err)}); the mirror starts from Rex's redraw`);
      }
    } else {
      this.log.warn("Rex's snapshot was over Oriel's limit; the mirror starts from Rex's redraw");
    }
    this.needSeed = true;
    void this.seed();
  }

  resize(message: ResizeMessage): void {
    if (this.disposed || this.restarting) return;
    this.cols = message.cols;
    this.rows = message.rows;
    if (this.tooLarge()) {
      if (this.state === "too_large") this.notifyState();
      else this.enterTooLarge();
      return;
    }
    if (this.state === "too_large") {
      this.log.info(`the block is ${this.cols}x${this.rows} now, small enough to keep; its stream starts over`);
      this.restart();
      return;
    }
    if (this.seeding) {
      this.pending.push({ kind: "resize", cols: this.cols, rows: this.rows });
      return;
    }
    const copy = this.copy;
    if (this.state !== "live" || !copy) return;
    try {
      copy.terminal.resize(this.cols, this.rows);
    } catch (err) {
      this.fail(`refused a resize to ${this.cols}x${this.rows}`, err);
      return;
    }
    const size = { cols: this.cols, rows: this.rows };
    for (const listener of [...this.resizeListeners]) this.notify(() => listener(size));
  }

  setTheme(message: ThemeMessage): void {
    this.themeMessage = message;
    for (const listener of [...this.themeListeners]) this.notify(() => listener(message));
  }

  childExited(exitCode: number): void {
    this.exit = exitCode;
    for (const listener of [...this.exitListeners]) this.notify(() => listener(exitCode));
  }

  /** After the control connection came back: a seed that failed while it was down is tried again. */
  resumePendingWork(): void {
    if (this.seeding || this.restarting || this.disposed) return;
    if (this.needSeed && this.state === "opening") void this.seed();
    else if (this.state === "live" && this.reseed) this.armQuiet();
  }

  bytes(data: Buffer): void {
    if (this.disposed || this.restarting || this.state === "too_large") return;
    if (this.seeding || this.state === "opening") {
      this.holdWhileOpening(data);
      if (this.needSeed && !this.seeding) this.armQuiet();
      return;
    }
    this.apply(data);
  }

  /** The screen and history as VT, with the primary screen first while the alternate one is up. */
  snapshot(): MirrorSnapshot | null {
    const copy = this.copy;
    if (this.state !== "live" || !copy) return null;
    try {
      const active = copy.terminal.formatVt();
      const data = copy.terminal.alternate() ? Buffer.concat([this.primaryBehind(copy), active]) : active;
      return {
        cols: this.cols,
        rows: this.rows,
        data: data.toString("utf8"),
        continuation: copy.terminal.continuation() ?? Buffer.alloc(0),
        epoch: this.epoch,
        position: this.position,
      };
    } catch (err) {
      this.fail("could not write its screen out", err);
      return null;
    }
  }

  since(epoch: number, position: number): Buffer | null {
    if (epoch !== this.epoch || position > this.position) return null;
    const oldest = this.recent[0]?.start ?? this.position;
    if (position < oldest) return null;
    const parts: Buffer[] = [];
    for (const chunk of this.recent) {
      const end = chunk.start + chunk.data.length;
      if (end <= position) continue;
      parts.push(position > chunk.start ? chunk.data.subarray(position - chunk.start) : chunk.data);
    }
    return Buffer.concat(parts);
  }

  dispose(): void {
    this.disposed = true;
    this.state = "opening";
    this.cancelSeed();
    this.dropCopy();
    this.outputListeners.clear();
    this.redrawListeners.clear();
    this.stateListeners.clear();
    this.resizeListeners.clear();
    this.themeListeners.clear();
    this.exitListeners.clear();
  }

  private tooLarge(): boolean {
    return this.cols * this.rows > this.maxCells;
  }

  private enterTooLarge(): void {
    this.log.info(
      `the block is ${this.cols}x${this.rows}, over ${this.maxCells} cells; the mirror keeps no copy until it shrinks`,
    );
    this.cancelSeed();
    this.dropCopy();
    this.setState("too_large");
  }

  private decode(snapshot: Buffer): Copy {
    const instance = new Ghostty(this.options.ghostty.module);
    const { terminal, end } = instance.decodeSnapshot(snapshot, {
      maxContinuationBytes: CONTINUATION_MAX_BYTES,
      beforeHistory: (decoded) => this.bound(decoded),
    });
    if (end !== snapshot.length) {
      terminal.free();
      throw new Error(`it ended at byte ${end} of ${snapshot.length}`);
    }
    if (terminal.cols() !== this.cols || terminal.rows() !== this.rows) terminal.resize(this.cols, this.rows);
    return { instance, terminal };
  }

  /** The limits Oriel sets on every terminal it keeps: the history, and what a program may make it hold. */
  private bound(terminal: GhosttyTerminal): void {
    terminal.setSize("SCROLLBACK_MAX_LINES", this.options.historyLines ?? HISTORY_LINES);
    terminal.setSize("SCROLLBACK_MAX_BYTES", NO_LIMIT);
    terminal.setSize("APC_MAX_BYTES", APC_MAX_BYTES);
    terminal.setSize("APC_MAX_BYTES_KITTY", 0);
    terminal.setSize("UNKNOWN_MAX_BYTES", 0);
    terminal.setSize("CLIPBOARD_WRITE_MAX_BYTES", 0);
    terminal.setSize("CONTINUATION_MAX_BYTES", CONTINUATION_MAX_BYTES);
  }

  /** The primary screen, from a copy that left the alternate one; the formatter draws only the active screen. */
  private primaryBehind(copy: Copy): Buffer {
    const behind = copy.instance.decodeSnapshot(copy.terminal.encodeSnapshot(), {
      maxContinuationBytes: CONTINUATION_MAX_BYTES,
      beforeHistory: (decoded) => this.bound(decoded),
    }).terminal;
    try {
      behind.write(LEAVE_ALTERNATE_SCREEN);
      return behind.formatVt();
    } finally {
      behind.free();
    }
  }

  private install(copy: Copy): void {
    this.copy = copy;
    this.needSeed = false;
    this.epoch += 1;
    this.position = 0;
    this.recent = [];
    this.recentBytes = 0;
    this.lastBytes = Buffer.alloc(0);
    // The redraw goes first: a hub joins its viewers when the block turns live, so they get one snapshot, not two.
    for (const listener of [...this.redrawListeners]) this.notify(() => listener(this.epoch));
    this.setState("live");
  }

  private holdWhileOpening(data: Buffer): void {
    if (this.overflowed()) return;
    this.pending.push({ kind: "bytes", data });
    this.pendingBytes += data.length;
    if (!this.overflowed()) return;
    this.pending = this.pending.filter((op) => op.kind === "resize");
  }

  private apply(data: Buffer): void {
    const copy = this.copy;
    if (!copy) return;
    try {
      copy.terminal.write(data);
    } catch (err) {
      this.fail("failed while writing output", err);
      return;
    }
    const start = this.position;
    this.position += data.length;
    this.recent.push({ start, data });
    this.recentBytes += data.length;
    const limit = this.options.recentOutputBytes ?? RECENT_OUTPUT_BYTES;
    while (this.recentBytes > limit && this.recent.length > 1) {
      this.recentBytes -= this.recent.shift()?.data.length ?? 0;
    }
    if (this.holdsPicture(data)) this.reseed = "picture";
    if (this.reseed) this.armQuiet();
    const output: MirrorOutput = { epoch: this.epoch, position: start, data };
    for (const listener of [...this.outputListeners]) this.notify(() => listener(output));
  }

  /** Whether the bytes hold a Kitty graphics command, even one split from the bytes before. */
  private holdsPicture(data: Buffer): boolean {
    const seam = Buffer.concat([this.lastBytes, data.subarray(0, KITTY_GRAPHICS.length - 1)]);
    this.lastBytes = Buffer.from(data.subarray(Math.max(0, data.length - (KITTY_GRAPHICS.length - 1))));
    return data.includes(KITTY_GRAPHICS) || seam.includes(KITTY_GRAPHICS);
  }

  /** Rex's vt redraw, written into a fresh terminal; the bytes and resizes that came during the read follow it. */
  private async seed(): Promise<void> {
    const generation = ++this.seedGeneration;
    this.seeding = true;
    this.pending = [];
    this.pendingBytes = 0;
    const stale = (): boolean => generation !== this.seedGeneration || this.disposed;
    const size = { cols: this.cols, rows: this.rows };
    let redraw: string;
    try {
      redraw = await this.options.format.vt();
    } catch (err) {
      if (stale()) return;
      this.log.warn(`reading the screen from Rex failed: ${errorMessage(err)}`);
      this.seedFailed();
      return;
    }
    if (stale()) return;
    const { ops, dropped } = this.takePending();
    let copy: Copy;
    let picture = false;
    try {
      const instance = new Ghostty(this.options.ghostty.module);
      const terminal = instance.newTerminal(size.cols, size.rows);
      copy = { instance, terminal };
      this.bound(terminal);
      terminal.write(Buffer.from(redraw, "utf8"));
      for (const op of ops) {
        if (op.kind === "resize") {
          terminal.resize(op.cols, op.rows);
        } else {
          terminal.write(op.data);
          picture ||= op.data.includes(KITTY_GRAPHICS);
        }
      }
    } catch (err) {
      this.seeding = false;
      this.fail("failed while writing Rex's redraw", err);
      return;
    }
    this.seeding = false;
    this.install(copy);
    this.reseed = dropped ? "dropped" : picture ? "picture" : null;
    if (this.reseed) this.armQuiet();
  }

  /** A redraw that couldn't be read: an opening mirror waits for output or the control connection to try again. */
  private seedFailed(): void {
    this.seeding = false;
    const copy = this.copy;
    if (this.state !== "live" || !copy) {
      this.needSeed = true;
      return;
    }
    const { ops, dropped } = this.takePending();
    for (const op of ops) {
      if (op.kind === "bytes") {
        this.apply(op.data);
        continue;
      }
      try {
        copy.terminal.resize(op.cols, op.rows);
      } catch (err) {
        this.fail(`refused a resize to ${op.cols}x${op.rows}`, err);
        return;
      }
    }
    if (dropped) this.reseed = "dropped";
    if (ops.length > 0 || dropped) this.armQuiet();
  }

  private takePending(): { ops: Op[]; dropped: boolean } {
    const dropped = this.overflowed();
    const ops = this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    return { ops, dropped };
  }

  private overflowed(): boolean {
    return this.pendingBytes > this.openingBufferBytes;
  }

  /** A trap, or a call libghostty refused: the copy can't be trusted, so the stream starts over. */
  private fail(what: string, err: unknown): void {
    if (this.disposed) return;
    this.log.error(`the mirror's terminal ${what} (${errorMessage(err)}); its stream starts over`);
    this.restart();
  }

  private restart(): void {
    this.cancelSeed();
    this.dropCopy();
    this.restarting = true;
    this.setState("opening");
    this.options.restart();
  }

  private cancelSeed(): void {
    this.seedGeneration += 1;
    this.seeding = false;
    this.needSeed = false;
    this.pending = [];
    this.pendingBytes = 0;
    this.reseed = null;
    this.clearQuiet();
  }

  private dropCopy(): void {
    this.copy = null;
    this.recent = [];
    this.recentBytes = 0;
  }

  private armQuiet(): void {
    this.clearQuiet();
    this.quietTimer = setTimeout(() => {
      this.quietTimer = null;
      this.onQuiet();
    }, this.quietMs);
  }

  private clearQuiet(): void {
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = null;
  }

  private onQuiet(): void {
    if (this.disposed || this.seeding || this.restarting) return;
    if (this.state === "opening") {
      if (this.needSeed) void this.seed();
      return;
    }
    if (this.state !== "live" || !this.reseed) return;
    this.log.info(
      this.reseed === "picture"
        ? "redrawing the mirror from Rex after a picture"
        : "redrawing the mirror from Rex after it dropped output while it was redrawn",
    );
    this.reseed = null;
    void this.seed();
  }

  private setState(state: MirrorState): void {
    if (state === this.state) return;
    this.state = state;
    this.notifyState();
  }

  private notifyState(): void {
    const state = this.state;
    for (const listener of [...this.stateListeners]) this.notify(() => listener(state));
  }

  private notify(run: () => void): void {
    try {
      run();
    } catch (err) {
      this.log.error(`a mirror listener threw: ${errorMessage(err)}`);
    }
  }
}
