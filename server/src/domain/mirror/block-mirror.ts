import addonSerialize from "@xterm/addon-serialize";
import xtermHeadless, { type Terminal as HeadlessTerminal } from "@xterm/headless";
import { sameScreen } from "../../lib/screen-text.js";
import type { ResizeMessage, ThemeMessage } from "../../lib/rex1.js";
import { silentLogger, type RexLogger } from "../rex/types.js";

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
  /** Escape sequences that redraw the screen, the bounded scrollback, the modes and the alternate screen. */
  data: string;
  epoch: number;
  /** Program bytes parsed since the seed when the snapshot was taken; `since` continues from here. */
  position: number;
}

export interface MirrorOutput {
  epoch: number;
  /** Where `data` starts, in program bytes since the seed. */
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

/**
 * One block's screen on the server: an xterm.js headless terminal seeded from Rex's vt redraw when the stream's
 * snapshot ends, fed every program byte after it, and checked against Rex's text once the output goes quiet.
 * Each seed starts a new epoch; positions count program bytes within one.
 */
export class BlockMirror {
  private readonly options: BlockMirrorOptions;
  private readonly log: RexLogger;
  private readonly quietMs: number;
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
  private redrawWhenQuiet = false;
  private droppedBytes = 0;
  private disposed = false;
  private readonly waiters = new Set<() => void>();
  private readonly outputListeners = new Set<Listener<MirrorOutput>>();
  private readonly redrawListeners = new Set<Listener<number>>();
  private readonly stateListeners = new Set<Listener<MirrorState>>();

  constructor(options: BlockMirrorOptions) {
    this.options = options;
    this.log = options.logger ?? silentLogger;
    this.quietMs = options.quietMs ?? QUIET_MS;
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

  /** Fires with the new epoch after every seed: a viewer asks for a new snapshot. */
  onRedraw(listener: Listener<number>): () => void {
    this.redrawListeners.add(listener);
    return () => this.redrawListeners.delete(listener);
  }

  onState(listener: Listener<MirrorState>): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /** A fresh stream began: what was kept is stale until the snapshot ends and the seed is read. */
  fresh(): void {
    this.seedGeneration += 1;
    this.epoch += 1;
    this.seeding = false;
    this.needSeed = false;
    this.pending = [];
    this.pendingBytes = 0;
    this.recent = [];
    this.recentBytes = 0;
    this.armed = null;
    this.redrawWhenQuiet = false;
    this.droppedBytes = 0;
    this.clearQuiet();
    this.setState("opening");
  }

  resize(message: ResizeMessage, first: boolean): void {
    this.cols = message.cols;
    this.rows = message.rows;
    if (first) {
      this.needSeed = true;
      void this.seed(true);
      return;
    }
    if (this.seeding) {
      this.pending.push({ kind: "resize", cols: message.cols, rows: message.rows });
    } else if (this.emulator && this.state === "live") {
      this.resizeInOrder(this.emulator.term, message.cols, message.rows);
      this.arm("check");
    }
  }

  setTheme(message: ThemeMessage): void {
    this.themeMessage = message;
  }

  childExited(exitCode: number): void {
    this.exit = exitCode;
  }

  /** The control connection came back: a seed that failed is tried again, and a pending check runs. */
  retrySeed(): void {
    if (this.seeding) return;
    if (this.needSeed && this.state === "opening") void this.seed(true);
    else if (this.state === "live" && (this.armed || this.redrawWhenQuiet) && !this.checking) this.armQuiet();
  }

  bytes(data: Buffer): void {
    if (this.disposed) return;
    this.outputCounter += 1;
    if (this.seeding || this.state === "opening") {
      this.holdWhileOpening(data);
    } else {
      this.apply(data);
    }
    if (this.armed || this.redrawWhenQuiet || (this.needSeed && this.state === "opening" && !this.seeding))
      this.armQuiet();
  }

  /** The screen as of the bytes parsed so far, or null while the mirror is still opening. */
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

  /** The program bytes after `position` in `epoch`, or null for another epoch or a position out of reach. */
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
  }

  private holdWhileOpening(data: Buffer): void {
    const cap = this.options.openingBufferBytes ?? OPENING_BUFFER_BYTES;
    if (this.pendingBytes + data.length > cap) {
      this.pending = [];
      this.pendingBytes = cap + 1;
      return;
    }
    if (this.pendingBytes > cap) return;
    this.pending.push({ kind: "bytes", data });
    this.pendingBytes += data.length;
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

  private async seed(armsCheck: boolean, verifyAfter = false): Promise<void> {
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
      this.log.warn(`reading the screen failed: ${err instanceof Error ? err.message : String(err)}`);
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
      this.log.error(`writing Rex's redraw failed: ${describeError(err)}`);
      this.seedFailed();
      return;
    }
    if (stale()) {
      this.retire(fresh);
      return;
    }
    const dropped = this.overflowed();
    const ops = this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    for (const op of ops) {
      if (op.kind === "bytes") fresh.term.write(op.data);
      else this.resizeInOrder(fresh.term, op.cols, op.rows);
    }
    const old = this.emulator;
    this.emulator = fresh;
    this.seeding = false;
    this.needSeed = false;
    this.redrawWhenQuiet = false;
    this.droppedBytes = 0;
    this.epoch += 1;
    this.position = 0;
    this.recent = [];
    this.recentBytes = 0;
    for (const retry of [...this.waiters]) retry();
    this.retire(old);
    this.setState("live");
    for (const listener of [...this.redrawListeners]) this.notify(() => listener(this.epoch));
    if (armsCheck || dropped) this.arm("check");
    else if (verifyAfter) this.arm("verify");
  }

  private seedFailed(): void {
    this.seeding = false;
    const emulator = this.emulator;
    if (this.state !== "live" || !emulator) return;
    const dropped = this.overflowed();
    const ops = this.pending;
    this.pending = [];
    this.pendingBytes = 0;
    for (const op of ops) {
      if (op.kind === "bytes") this.apply(op.data);
      else this.resizeInOrder(emulator.term, op.cols, op.rows);
    }
    this.armed = "check";
    this.armCount += 1;
    if (ops.length > 0 || dropped) this.armQuiet();
  }

  private overflowed(): boolean {
    return this.pendingBytes > (this.options.openingBufferBytes ?? OPENING_BUFFER_BYTES);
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
      if (!this.redrawWhenQuiet) {
        this.log.warn(`the mirror fell behind the output and drops it until it is redrawn: ${describeError(err)}`);
      }
      this.redrawWhenQuiet = true;
      this.droppedBytes += data.length;
      this.armQuiet();
      return false;
    }
  }

  private runCallback(callback: () => void): void {
    try {
      callback();
    } catch (err) {
      if (this.disposed) return;
      this.log.error(`the mirror's terminal refused an update, so it is redrawn: ${describeError(err)}`);
      this.redrawWhenQuiet = true;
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
    const serializer = new SerializeAddon();
    term.loadAddon(serializer);
    return { term, serializer };
  }

  private retire(emulator: Emulator | null): void {
    if (!emulator) return;
    try {
      emulator.term.dispose();
    } catch (err) {
      this.log.debug(`disposing a terminal failed: ${err instanceof Error ? err.message : String(err)}`);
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
        this.checking = false;
        this.log.error(`comparing the screen with Rex's failed: ${describeError(err)}`);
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
      if (this.needSeed) void this.seed(true);
      return;
    }
    if (this.redrawWhenQuiet) {
      this.log.info(
        this.droppedBytes > 0
          ? `redrawing from Rex after the mirror dropped ${this.droppedBytes} bytes of output`
          : "redrawing from Rex after an error in the mirror",
      );
      void this.seed(false, true);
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
      this.checking = false;
      if (armCount === this.armCount) this.armed = null;
      this.log.warn(`checking the screen failed: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    this.checking = false;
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
    void this.seed(false, true);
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
      this.log.error(`a mirror listener threw: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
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
