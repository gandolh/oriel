import addonSerialize from "@xterm/addon-serialize";
import xtermHeadless, { type Terminal as HeadlessTerminal } from "@xterm/headless";
import { errorMessage } from "../../lib/errors.js";
import { sameScreen } from "../../lib/screen-text.js";
import type { ResizeMessage, ThemeMessage } from "../../lib/rex1.js";
import { silentLogger, type RexLogger } from "../rex/types.js";
import { boundCounts } from "./bounded-counts.js";

const { Terminal } = xtermHeadless;
const { SerializeAddon } = addonSerialize;

export const SCROLLBACK_LINES = 5000;
export const RECENT_OUTPUT_BYTES = 4 * 1024 * 1024;
export const OPENING_BUFFER_BYTES = 4 * 1024 * 1024;
export const QUIET_MS = 300;

export type MirrorState = "opening" | "live";

export interface FormatSource {
  vt(): Promise<string>;
  text(): Promise<string>;
}

export interface MirrorSnapshot {
  cols: number;
  rows: number;
  data: string;
  epoch: number;
  position: number;
}

export interface MirrorOutput {
  epoch: number;
  position: number;
  data: Buffer;
}

export interface BlockMirrorOptions {
  format: FormatSource;
  logger?: RexLogger;
  quietMs?: number;
  scrollbackLines?: number;
  recentOutputBytes?: number;
  openingBufferBytes?: number;
}

type Op = { kind: "bytes"; data: Buffer } | { kind: "resize"; cols: number; rows: number };
type Check = null | "check" | "verify";
type Listener<T> = (value: T) => void;

interface Emulator {
  term: HeadlessTerminal;
  serializer: InstanceType<typeof SerializeAddon>;
}

export class BlockMirror {
  private readonly options: BlockMirrorOptions;
  private readonly log: RexLogger;
  private readonly quietMs: number;
  private readonly openingBufferBytes: number;
  private state: MirrorState = "opening";
  private emulator: Emulator | null = null;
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
  private pending: Op[] = [];
  private pendingBytes = 0;
  private outputCounter = 0;
  private armed: Check = null;
  private armCount = 0;
  private checking = false;
  private quietTimer: NodeJS.Timeout | null = null;
  private redraw: { droppedBytes: number } | null = null;
  private disposed = false;
  private readonly waiters = new Set<() => void>();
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

  startOver(): void {
    this.seedGeneration += 1;
    this.epoch += 1;
    this.seeding = false;
    this.needSeed = false;
    this.pending = [];
    this.pendingBytes = 0;
    this.recent = [];
    this.recentBytes = 0;
    this.armed = null;
    this.redraw = null;
    this.clearQuiet();
    this.setState("opening");
  }

  open(message: ResizeMessage): void {
    this.cols = message.cols;
    this.rows = message.rows;
    this.needSeed = true;
    void this.seed("check");
  }

  resize(message: ResizeMessage): void {
    this.cols = message.cols;
    this.rows = message.rows;
    if (this.seeding) {
      this.pending.push({ kind: "resize", cols: message.cols, rows: message.rows });
    } else if (this.emulator && this.state === "live") {
      this.resizeInOrder(this.emulator.term, message.cols, message.rows);
      this.arm("check");
      const size = { cols: message.cols, rows: message.rows };
      for (const listener of [...this.resizeListeners]) this.notify(() => listener(size));
    }
  }

  setTheme(message: ThemeMessage): void {
    this.themeMessage = message;
    for (const listener of [...this.themeListeners]) this.notify(() => listener(message));
  }

  childExited(exitCode: number): void {
    this.exit = exitCode;
    for (const listener of [...this.exitListeners]) this.notify(() => listener(exitCode));
  }

  resumePendingWork(): void {
    if (this.seeding) return;
    if (this.needSeed && this.state === "opening") void this.seed("check");
    else if (this.state === "live" && this.hasQuietWork() && !this.checking) this.armQuiet();
  }

  bytes(data: Buffer): void {
    if (this.disposed) return;
    this.outputCounter += 1;
    if (this.seeding || this.state === "opening") {
      this.holdWhileOpening(data);
    } else {
      this.apply(data);
    }
    if (this.hasQuietWork() || (this.needSeed && this.state === "opening" && !this.seeding)) this.armQuiet();
  }

  snapshot(): Promise<MirrorSnapshot | null> {
    const emulator = this.emulator;
    if (this.state !== "live" || !emulator) return Promise.resolve(null);
    const { epoch, position } = this;
    return new Promise((resolve) => {
      const retry = (): void => {
        this.waiters.delete(retry);
        resolve(this.snapshot());
      };
      this.waiters.add(retry);
      this.writeOrDrop(emulator.term, "", () => {
        if (!this.waiters.has(retry)) return;
        const data = emulator.serializer.serialize();
        this.waiters.delete(retry);
        resolve({ cols: emulator.term.cols, rows: emulator.term.rows, data, epoch, position });
      });
    });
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
    this.seedGeneration += 1;
    for (const retry of [...this.waiters]) retry();
    this.clearQuiet();
    this.retire(this.emulator);
    this.emulator = null;
    this.outputListeners.clear();
    this.redrawListeners.clear();
    this.stateListeners.clear();
    this.resizeListeners.clear();
    this.themeListeners.clear();
    this.exitListeners.clear();
  }

  private holdWhileOpening(data: Buffer): void {
    this.pending.push({ kind: "bytes", data });
    this.pendingBytes += data.length;
    if (!this.overflowed()) return;
    this.pending = [];
    this.pendingBytes = this.openingBufferBytes + 1;
  }

  private apply(data: Buffer): void {
    const emulator = this.emulator;
    if (!emulator || !this.writeOrDrop(emulator.term, data)) return;
    const start = this.position;
    this.position += data.length;
    this.recent.push({ start, data });
    this.recentBytes += data.length;
    const limit = this.options.recentOutputBytes ?? RECENT_OUTPUT_BYTES;
    while (this.recentBytes > limit && this.recent.length > 1) {
      this.recentBytes -= this.recent.shift()?.data.length ?? 0;
    }
    const output: MirrorOutput = { epoch: this.epoch, position: start, data };
    for (const listener of [...this.outputListeners]) this.notify(() => listener(output));
  }

  private async seed(after: "check" | "verify"): Promise<void> {
    const generation = ++this.seedGeneration;
    this.seeding = true;
    this.pending = [];
    this.pendingBytes = 0;
    const stale = (): boolean => generation !== this.seedGeneration || this.disposed;
    let redraw: string;
    try {
      redraw = await this.options.format.vt();
    } catch (err) {
      if (stale()) return;
      this.log.warn(`reading the screen failed: ${errorMessage(err)}`);
      this.seedFailed();
      return;
    }
    if (stale()) return;
    let fresh: Emulator | null = null;
    try {
      fresh = this.createEmulator();
      await write(fresh.term, redraw);
    } catch (err) {
      this.retire(fresh);
      if (stale()) return;
      this.log.error(`writing Rex's redraw failed: ${errorMessage(err)}`);
      this.seedFailed();
      return;
    }
    if (stale()) {
      this.retire(fresh);
      return;
    }
    const { ops, dropped } = this.takePending();
    for (const op of ops) {
      if (op.kind === "bytes") fresh.term.write(op.data);
      else this.resizeInOrder(fresh.term, op.cols, op.rows);
    }
    const old = this.emulator;
    this.emulator = fresh;
    this.seeding = false;
    this.needSeed = false;
    this.redraw = null;
    this.epoch += 1;
    this.position = 0;
    this.recent = [];
    this.recentBytes = 0;
    for (const retry of [...this.waiters]) retry();
    this.retire(old);
    this.setState("live");
    for (const listener of [...this.redrawListeners]) this.notify(() => listener(this.epoch));
    this.arm(dropped ? "check" : after);
  }

  private seedFailed(): void {
    this.seeding = false;
    const emulator = this.emulator;
    if (this.state !== "live" || !emulator) return;
    const { ops, dropped } = this.takePending();
    for (const op of ops) {
      if (op.kind === "bytes") this.apply(op.data);
      else this.resizeInOrder(emulator.term, op.cols, op.rows);
    }
    this.armed = "check";
    this.armCount += 1;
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

  private hasQuietWork(): boolean {
    return this.armed !== null || this.redraw !== null;
  }

  private resizeInOrder(term: HeadlessTerminal, cols: number, rows: number): void {
    this.writeOrDrop(term, "", () => {
      if (this.emulator?.term === term) term.resize(cols, rows);
    });
  }

  private writeOrDrop(term: HeadlessTerminal, data: string | Uint8Array, callback?: () => void): boolean {
    try {
      term.write(data, callback && (() => this.runCallback(callback)));
      return true;
    } catch (err) {
      if (!this.redraw) {
        this.log.warn(`the mirror fell behind the output and drops it until it is redrawn: ${errorMessage(err)}`);
      }
      this.redraw ??= { droppedBytes: 0 };
      this.redraw.droppedBytes += data.length;
      this.armQuiet();
      return false;
    }
  }

  private runCallback(callback: () => void): void {
    try {
      callback();
    } catch (err) {
      if (this.disposed) return;
      this.log.error(`the mirror's terminal refused an update, so it is redrawn: ${errorMessage(err)}`);
      this.redraw ??= { droppedBytes: 0 };
      this.armQuiet();
    }
  }

  private createEmulator(): Emulator {
    const term = new Terminal({
      cols: this.cols,
      rows: this.rows,
      scrollback: this.options.scrollbackLines ?? SCROLLBACK_LINES,
      allowProposedApi: true,
    });
    boundCounts(term, () => this.repeatRefused(term));
    const serializer = new SerializeAddon();
    term.loadAddon(serializer);
    return { term, serializer };
  }

  private repeatRefused(term: HeadlessTerminal): void {
    if (this.disposed || this.state !== "live" || this.emulator?.term !== term) return;
    if (this.armed !== "check") {
      this.log.warn(
        "the mirror refused a repeat too large to copy; it checks its screen with Rex's when output goes quiet",
      );
    }
    this.arm("check");
  }

  private retire(emulator: Emulator | null): void {
    if (!emulator) return;
    try {
      emulator.term.dispose();
    } catch (err) {
      this.log.debug(`disposing a terminal failed: ${errorMessage(err)}`);
    }
  }

  private arm(mode: Check): void {
    this.armed = mode;
    this.armCount += 1;
    this.armQuiet();
  }

  private armQuiet(): void {
    this.clearQuiet();
    this.quietTimer = setTimeout(() => {
      this.quietTimer = null;
      this.onQuiet().catch((err: unknown) => {
        this.log.error(`comparing the screen with Rex's failed: ${errorMessage(err)}`);
      });
    }, this.quietMs);
  }

  private clearQuiet(): void {
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = null;
  }

  private async onQuiet(): Promise<void> {
    if (this.disposed || this.seeding || this.checking) return;
    if (this.state === "opening") {
      if (this.needSeed) void this.seed("check");
      return;
    }
    if (this.redraw) {
      this.log.info(
        this.redraw.droppedBytes > 0
          ? `redrawing from Rex after the mirror dropped ${this.redraw.droppedBytes} bytes of output`
          : "redrawing from Rex after an error in the mirror",
      );
      void this.seed("verify");
      return;
    }
    const mode = this.armed;
    const emulator = this.emulator;
    if (!mode || !emulator) return;
    this.checking = true;
    const counter = this.outputCounter;
    const armCount = this.armCount;
    const generation = this.seedGeneration;
    let text: string;
    try {
      text = await this.options.format.text();
      await write(emulator.term, "");
    } catch (err) {
      if (armCount === this.armCount) this.armed = null;
      this.log.warn(`checking the screen failed: ${errorMessage(err)}`);
      return;
    } finally {
      this.checking = false;
    }
    if (this.disposed || generation !== this.seedGeneration) return;
    if (counter !== this.outputCounter || armCount !== this.armCount) {
      this.armQuiet();
      return;
    }
    this.armed = null;
    if (sameScreen(screenLines(emulator.term), text, this.rows)) return;
    if (mode === "verify") {
      this.log.warn("the mirror's screen still differs from Rex's after one redraw; left until the next resize");
      return;
    }
    this.log.info("the mirror's screen differs from Rex's; redrawing from Rex");
    void this.seed("verify");
  }

  private setState(state: MirrorState): void {
    if (state === this.state) return;
    this.state = state;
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

function write(term: HeadlessTerminal, data: string | Uint8Array): Promise<void> {
  return new Promise((resolve) => term.write(data, resolve));
}

function screenLines(term: HeadlessTerminal): string[] {
  const buffer = term.buffer.active;
  const lines: string[] = [];
  for (let y = 0; y < buffer.length; y += 1) lines.push(buffer.getLine(y)?.translateToString(true) ?? "");
  return lines;
}
