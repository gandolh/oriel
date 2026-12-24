import {
  REX_CELL,
  VIEWER_CLOSE,
  VIEWER_TOO_LARGE,
  type BlockTheme,
  type CellSize,
  type ViewerServerMessage,
} from "@oriel/shared";
import type { BlockHandle, BlockStreamState } from "../../domain/mirror/index.js";
import { BLOCK_CLOSED_REASON } from "../../domain/rex/index.js";
import type { ThemeMessage } from "../../lib/rex1.js";
import type { InputQueue } from "./input-queue.js";
import type { Viewer } from "./viewer.js";

export interface BlockHubOptions {
  handle: BlockHandle;
  input: InputQueue;
  maxQueuedBytes: number;
  /** `quiet` settles once the hub's queue sends Rex nothing more. */
  onEmpty: (quiet: Promise<void>) => void;
}

function toBlockTheme(message: ThemeMessage): BlockTheme {
  return {
    foreground: message.foreground ?? null,
    background: message.background ?? null,
    cursor: message.cursor ?? null,
    palette: message.palette ?? null,
    scheme: message.scheme ?? null,
  };
}

export class BlockHub {
  readonly input: InputQueue;
  private readonly options: BlockHubOptions;
  private readonly viewers = new Set<Viewer>();
  private readonly unsubscribe: Array<() => void>;
  private disposed = false;

  constructor(options: BlockHubOptions) {
    this.options = options;
    this.input = options.input;
    const { handle } = options;
    const { mirror } = handle;
    this.unsubscribe = [
      handle.onState((state) => this.onState(state)),
      mirror.onOutput(({ epoch, position, data }) => this.onOutput(epoch, position, data)),
      mirror.onRedraw(() => this.redrawAll()),
      mirror.onResize(({ cols, rows }) => this.onResize(cols, rows)),
      mirror.onTheme((theme) =>
        this.toLive((viewer) => viewer.sendMessage({ type: "theme", theme: toBlockTheme(theme) })),
      ),
      mirror.onExit((code) => this.toLive((viewer) => viewer.sendMessage({ type: "exited", code }))),
    ];
  }

  size(): number {
    return this.viewers.size;
  }

  add(viewer: Viewer): void {
    this.viewers.add(viewer);
    viewer.sendMessage(stateMessage(this.options.handle.state()));
    this.join(viewer);
  }

  remove(viewer: Viewer): void {
    if (!this.viewers.delete(viewer) || this.disposed) return;
    if (this.viewers.size === 0) this.end(this.input.leave(viewer.focused));
    else if (viewer.focused && !this.hasFocus()) this.input.sayFocusOut();
  }

  rejoinDrained(viewer: Viewer): void {
    if (this.viewers.has(viewer)) this.join(viewer);
  }

  /** Rex hears nothing of the focus here, except when only the stream failed: the block lives on without its pages. */
  closeAll(code: number, reason: string): void {
    for (const viewer of [...this.viewers]) viewer.close(code, reason);
    if (this.disposed) return;
    this.end(code === VIEWER_CLOSE.streamFailed ? this.input.leave(this.hasFocus()) : this.input.stop());
  }

  private hasFocus(): boolean {
    return [...this.viewers].some((viewer) => viewer.focused);
  }

  private end(quiet: Promise<void>): void {
    this.disposed = true;
    for (const stop of this.unsubscribe) stop();
    this.options.handle.release();
    this.options.onEmpty(quiet);
  }

  private join(viewer: Viewer): void {
    viewer.phase = "joining";
    this.requestSnapshot();
  }

  private onState(state: BlockStreamState): void {
    for (const viewer of this.viewers) viewer.sendMessage(stateMessage(state));
    if (state.state === "live") {
      this.requestSnapshot();
    } else if (state.state === "closed") {
      const blockClosed = state.reason === BLOCK_CLOSED_REASON;
      this.closeAll(
        blockClosed ? VIEWER_CLOSE.blockClosed : VIEWER_CLOSE.streamFailed,
        blockClosed ? BLOCK_CLOSED_REASON : "stream failed",
      );
    }
  }

  private onOutput(epoch: number, position: number, data: Buffer): void {
    const end = position + data.length;
    for (const viewer of this.viewers) {
      if (viewer.phase !== "live" || end <= viewer.position) continue;
      if (epoch !== viewer.epoch || position > viewer.position) {
        this.join(viewer);
        continue;
      }
      viewer.sendBytes(data.subarray(viewer.position - position));
      viewer.position = end;
      this.checkBehind(viewer);
    }
  }

  private onResize(cols: number, rows: number): void {
    const cell = cellToSend(this.options.handle.mirror.cellSize());
    this.toLive((viewer) => viewer.sendMessage({ type: "resize", cols, rows, ...cell }));
  }

  private redrawAll(): void {
    for (const viewer of this.viewers) if (viewer.phase !== "behind") viewer.phase = "joining";
    this.requestSnapshot();
  }

  private toLive(send: (viewer: Viewer) => void): void {
    for (const viewer of this.viewers) {
      if (viewer.phase !== "live") continue;
      send(viewer);
      this.checkBehind(viewer);
    }
  }

  private checkBehind(viewer: Viewer): void {
    if (viewer.phase === "live" && viewer.queuedBytes() > this.options.maxQueuedBytes + viewer.allowance) {
      viewer.phase = "behind";
    }
  }

  /** Joins every waiting viewer from one snapshot of the mirror, taken at once, then the bytes after it. */
  private requestSnapshot(): void {
    if (this.disposed || this.options.handle.state().state !== "live") return;
    if (![...this.viewers].some((viewer) => viewer.phase === "joining")) return;
    const { mirror } = this.options.handle;
    const snapshot = mirror.snapshot();
    const rest = snapshot ? mirror.since(snapshot.epoch, snapshot.position) : null;
    if (!snapshot || !rest) return;
    const theme = mirror.theme();
    for (const viewer of this.viewers) {
      if (viewer.phase !== "joining") continue;
      viewer.allowance = viewer.sendMessage({
        type: "snapshot",
        cols: snapshot.cols,
        rows: snapshot.rows,
        epoch: snapshot.epoch,
        data: snapshot.data,
        ...cellToSend(mirror.cellSize()),
        theme: theme ? toBlockTheme(theme) : null,
        exitCode: mirror.exitCode(),
      });
      viewer.sendBytes(Buffer.concat([snapshot.continuation, rest]));
      viewer.phase = "live";
      viewer.epoch = snapshot.epoch;
      viewer.position = snapshot.position + rest.length;
      this.checkBehind(viewer);
    }
  }
}

function cellToSend(cell: CellSize): { cell?: CellSize } {
  return cell.width === REX_CELL.width && cell.height === REX_CELL.height ? {} : { cell };
}

function stateMessage(state: BlockStreamState): ViewerServerMessage {
  if (state.state === "closed") return { type: "state", state: state.state, reason: state.reason };
  if (state.state === "opening" && state.tooLarge) {
    return { type: "state", state: state.state, reason: VIEWER_TOO_LARGE, ...state.tooLarge };
  }
  return { type: "state", state: state.state };
}
