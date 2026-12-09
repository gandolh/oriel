import { VIEWER_CLOSE, type BlockTheme } from "@oriel/shared";
import type { BlockHandle, BlockStreamState } from "../../domain/mirror/index.js";
import { BLOCK_CLOSED_REASON, type RexLogger } from "../../domain/rex/index.js";
import { errorMessage } from "../../lib/errors.js";
import type { ThemeMessage } from "../../lib/rex1.js";
import type { InputQueue } from "./input-queue.js";
import type { Viewer } from "./viewer.js";

export interface BlockHubOptions {
  handle: BlockHandle;
  input: InputQueue;
  logger: RexLogger;
  maxQueuedBytes: number;
  onEmpty: () => void;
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
  private snapshotting = false;
  private snapshotStale = false;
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
    if (!this.viewers.delete(viewer) || this.viewers.size > 0) return;
    this.end();
  }

  rejoinDrained(viewer: Viewer): void {
    if (this.viewers.has(viewer)) this.join(viewer);
  }

  closeAll(code: number, reason: string): void {
    for (const viewer of [...this.viewers]) viewer.close(code, reason);
    this.end();
  }

  private end(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const stop of this.unsubscribe) stop();
    this.options.input.stop();
    this.options.handle.release();
    this.options.onEmpty();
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
    if (this.snapshotting) this.snapshotStale = true;
    this.toLive((viewer) => viewer.sendMessage({ type: "resize", cols, rows }));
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

  private requestSnapshot(): void {
    if (this.disposed || this.snapshotting || this.options.handle.state().state !== "live") return;
    if (![...this.viewers].some((viewer) => viewer.phase === "joining")) return;
    this.snapshotting = true;
    this.snapshotStale = false;
    this.takeSnapshot().catch((err: unknown) => {
      this.snapshotting = false;
      this.options.logger.error(`a viewer's snapshot failed: ${errorMessage(err)}`);
    });
  }

  private async takeSnapshot(): Promise<void> {
    const { mirror } = this.options.handle;
    const snapshot = await mirror.snapshot();
    this.snapshotting = false;
    if (this.disposed) return;
    const rest = snapshot && !this.snapshotStale ? mirror.since(snapshot.epoch, snapshot.position) : null;
    if (!snapshot || !rest) {
      this.requestSnapshot();
      return;
    }
    const theme = mirror.theme();
    for (const viewer of this.viewers) {
      if (viewer.phase !== "joining") continue;
      viewer.allowance = viewer.sendMessage({
        type: "snapshot",
        cols: snapshot.cols,
        rows: snapshot.rows,
        epoch: snapshot.epoch,
        data: snapshot.data,
        theme: theme ? toBlockTheme(theme) : null,
        exitCode: mirror.exitCode(),
      });
      viewer.sendBytes(rest);
      viewer.phase = "live";
      viewer.epoch = snapshot.epoch;
      viewer.position = snapshot.position + rest.length;
      this.checkBehind(viewer);
    }
  }
}

function stateMessage(state: BlockStreamState) {
  return state.state === "closed"
    ? { type: "state" as const, state: state.state, reason: state.reason }
    : { type: "state" as const, state: state.state };
}
