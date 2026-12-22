import { REX_CELL, type CellSize } from "@oriel/shared";
import { errorMessage } from "../../lib/errors.js";
import type { ResizeMessage, ThemeMessage } from "../../lib/rex1.js";
import { silentLogger, type RexLogger } from "../rex/types.js";
import { Ghostty, NO_LIMIT, type GhosttyModule, type GhosttyTerminal } from "./ghostty/binding.js";
import { Pictures, type PictureNews } from "./pictures.js";

export const HISTORY_LINES = 5000;
export const RECENT_OUTPUT_BYTES = 4 * 1024 * 1024;
export const OPENING_BUFFER_BYTES = 4 * 1024 * 1024;
/** A block of more cells than this has no copy: at 5000x5000 one instance reached 579 MiB. */
export const MAX_CELLS = 2_000_000;
export const QUIET_MS = 300;
/** The longest unfinished sequence or character a terminal keeps, so a copy can be encoded and a viewer finish it. */
const CONTINUATION_MAX_BYTES = 64 * 1024;
/** A program's APC string, one piece of a picture included; Rex's own rex1 messages never reach the mirror. */
const APC_MAX_BYTES = 64 * 1024;
/** Decoded pictures each screen of a terminal keeps, the oldest dropped first: one of 2560x1440 is 14.1 MiB. */
export const PICTURE_BYTES = 16 * 1024 * 1024;
/**
 * How often a block's stream may start over for a picture its copy refused. A stream gets three fresh starts a
 * minute and then waits, with its terminal closed to viewers, so pictures leave one for a stream that breaks.
 */
const PICTURE_RESTARTS = { count: 2, windowMs: 60_000, gapMs: 5_000 };
const LEAVE_ALTERNATE_SCREEN = Buffer.from("\x1b[?1049l");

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
type Listener<T> = (value: T) => void;

interface Copy {
  instance: Ghostty;
  terminal: GhosttyTerminal;
  pictures: Pictures;
}

/**
 * The server's copy of one block's terminal, in its own libghostty-vt instance, decoded from Rex's snapshot and
 * kept by every byte after it, its pictures included. Rex's vt redraw, which carries no pictures, seeds it only when
 * the snapshot doesn't decode. A picture the copy refuses starts the stream over, for Rex's snapshot of it.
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
  private cell = REX_CELL;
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
  /** Output was dropped during a redraw, so the copy needs another. */
  private dropped = false;
  /** The copy refused a picture Rex may have taken. */
  private refused = false;
  /** Viewers that follow the output are missing a picture the copy has: a snapshot at the next quiet moment. */
  private viewersBehind = false;
  private pictureRestarts: number[] = [];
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

  /** The size of a cell that says how many cells a picture covers. */
  cellSize(): CellSize {
    return this.cell;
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
    this.takeSize(message);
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
    this.takeSize(message);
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
      copy.terminal.resize(this.cols, this.rows, this.cell);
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
    else if (this.state === "live" && this.dropped) this.armQuiet();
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

  /** The screen, history and pictures as VT, with the primary screen first while the alternate one is up. */
  snapshot(): MirrorSnapshot | null {
    const copy = this.copy;
    if (this.state !== "live" || !copy) return null;
    // A viewer that joins between two pieces of a picture never gets the first ones.
    if (copy.pictures.isArriving()) this.viewersBehind = true;
    try {
      const active = copy.pictures.formatVt();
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

  private takeSize(message: ResizeMessage): void {
    this.cols = message.cols;
    this.rows = message.rows;
    const { cell_width_px: width = 0, cell_height_px: height = 0 } = message;
    if (width > 0 && height > 0) this.cell = { width: Math.round(width), height: Math.round(height) };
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
    const { terminal, end, pictureIds } = this.decodeInto(instance, snapshot);
    if (end !== snapshot.length) {
      terminal.free();
      throw new Error(`it ended at byte ${end} of ${snapshot.length}`);
    }
    const pixels = terminal.pixelSize();
    const sized = pixels.width === this.cols * this.cell.width && pixels.height === this.rows * this.cell.height;
    if (terminal.cols() !== this.cols || terminal.rows() !== this.rows || !sized) {
      terminal.resize(this.cols, this.rows, this.cell);
    }
    return { instance, terminal, pictures: new Pictures(terminal, pictureIds) };
  }

  private decodeInto(instance: Ghostty, snapshot: Buffer): ReturnType<Ghostty["decodeSnapshot"]> {
    return instance.decodeSnapshot(snapshot, {
      maxContinuationBytes: CONTINUATION_MAX_BYTES,
      pictureBytes: PICTURE_BYTES,
      beforeHistory: (decoded) => this.bound(decoded),
    });
  }

  /** The limits Oriel sets on every terminal it keeps: the history, and what a program may make it hold. */
  private bound(terminal: GhosttyTerminal): void {
    terminal.setSize("SCROLLBACK_MAX_LINES", this.options.historyLines ?? HISTORY_LINES);
    terminal.setSize("SCROLLBACK_MAX_BYTES", NO_LIMIT);
    terminal.setSize("APC_MAX_BYTES", APC_MAX_BYTES);
    terminal.setPictureBytes(PICTURE_BYTES);
    terminal.setSize("UNKNOWN_MAX_BYTES", 0);
    terminal.setSize("CLIPBOARD_WRITE_MAX_BYTES", 0);
    terminal.setSize("CONTINUATION_MAX_BYTES", CONTINUATION_MAX_BYTES);
  }

  /**
   * The primary screen, from a copy that left the alternate one; the formatter draws only the active screen. A copy
   * with pictures goes into an instance of its own, dropped after: memory the block's instance grew it would keep.
   */
  private primaryBehind(copy: Copy): Buffer {
    const instance = copy.pictures.hasHeldAny() ? new Ghostty(this.options.ghostty.module) : copy.instance;
    const { terminal: behind } = this.decodeInto(instance, copy.terminal.encodeSnapshot());
    try {
      behind.write(LEAVE_ALTERNATE_SCREEN);
      return new Pictures(behind, copy.pictures.knownIds()).formatVt();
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
      this.hear(copy.pictures.write(data));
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
    if (this.dropped || this.refused || this.viewersBehind) this.armQuiet();
    const output: MirrorOutput = { epoch: this.epoch, position: start, data };
    for (const listener of [...this.outputListeners]) this.notify(() => listener(output));
  }

  private hear(news: PictureNews): void {
    this.refused ||= news.refused;
    this.viewersBehind ||= news.unseen;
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
    try {
      const instance = new Ghostty(this.options.ghostty.module);
      const terminal = instance.newTerminal(size.cols, size.rows);
      this.bound(terminal);
      terminal.resize(size.cols, size.rows, this.cell);
      copy = { instance, terminal, pictures: new Pictures(terminal) };
      copy.pictures.write(Buffer.from(redraw, "utf8"));
      for (const op of ops) {
        if (op.kind === "resize") terminal.resize(op.cols, op.rows, this.cell);
        else this.hear({ ...copy.pictures.write(op.data), unseen: false });
      }
    } catch (err) {
      this.seeding = false;
      this.fail("failed while writing Rex's redraw", err);
      return;
    }
    this.seeding = false;
    this.install(copy);
    this.dropped = dropped;
    if (this.dropped || this.refused) this.armQuiet();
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
        copy.terminal.resize(op.cols, op.rows, this.cell);
      } catch (err) {
        this.fail(`refused a resize to ${op.cols}x${op.rows}`, err);
        return;
      }
    }
    this.dropped ||= dropped;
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
    this.dropped = false;
    this.refused = false;
    this.viewersBehind = false;
    this.clearQuiet();
  }

  private dropCopy(): void {
    this.copy = null;
    this.recent = [];
    this.recentBytes = 0;
  }

  private armQuiet(delayMs = this.quietMs): void {
    this.clearQuiet();
    this.quietTimer = setTimeout(() => {
      this.quietTimer = null;
      this.onQuiet();
    }, delayMs);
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
    if (this.state !== "live") return;
    if (this.dropped) {
      this.log.info("redrawing the mirror from Rex after it dropped output while it was redrawn");
      this.dropped = false;
      void this.seed();
      return;
    }
    if (this.refused && this.startOverForPicture()) return;
    if (!this.viewersBehind || this.copy?.pictures.isArriving()) return;
    this.viewersBehind = false;
    for (const listener of [...this.redrawListeners]) this.notify(() => listener(this.epoch));
  }

  /** False while the last such restarts are too recent: the terminal stays open, and this is tried again later. */
  private startOverForPicture(): boolean {
    const { count, windowMs, gapMs } = PICTURE_RESTARTS;
    const now = performance.now();
    this.pictureRestarts = this.pictureRestarts.filter((at) => now - at < windowMs);
    const [oldest = now] = this.pictureRestarts;
    const latest = this.pictureRestarts.at(-1) ?? now - gapMs;
    const wait = Math.max(latest + gapMs, this.pictureRestarts.length < count ? now : oldest + windowMs) - now;
    if (wait > 0) {
      this.armQuiet(wait);
      return false;
    }
    this.pictureRestarts.push(now);
    this.log.info("the mirror refused a picture; its stream starts over for Rex's snapshot of it");
    this.restart();
    return true;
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
