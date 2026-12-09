import type { ViewerClientMessage } from "@oriel/shared";

export interface Size {
  cols: number;
  rows: number;
}

type Resize = Extract<ViewerClientMessage, { type: "resize" }>;

const same = (a: Size | null, b: Size | null): boolean => a?.cols === b?.cols && a?.rows === b?.rows;
const label = (size: Size): string => `${size.cols}x${size.rows}`;

/**
 * The block's size against the size that fits the pane. The page asks Rex for the pane's size whenever it
 * changes (it applies while Oriel owns the block or no client does), and claims the block before the owner
 * types if the sizes still differ: the screen being typed on should fit. Looking never claims.
 */
export class SizeKeeper {
  private block: Size | null = null;
  private fitted: Size | null = null;
  private asked: string | null = null;
  private claimed: string | null = null;

  blockSize(): Size | null {
    return this.block;
  }

  setBlock(size: Size): void {
    this.block = size;
  }

  /** A fresh snapshot: the block's size, and every request and claim to be made again. */
  restart(size: Size): void {
    this.block = size;
    this.asked = null;
    this.claimed = null;
  }

  setFitted(size: Size | null): void {
    if (same(size, this.fitted)) return;
    this.fitted = size;
    this.asked = null;
  }

  /** A request for the pane's size, once per size, when it differs from the block's. */
  request(): Resize | null {
    const { fitted } = this;
    if (!fitted || !this.block || same(fitted, this.block) || this.asked === label(fitted)) return null;
    this.asked = label(fitted);
    return { type: "resize", cols: fitted.cols, rows: fitted.rows };
  }

  /** Before a key, a paste or composed text: claim the block if its size still differs from the pane's. */
  beforeTyping(): Resize | null {
    const { fitted, block } = this;
    if (!fitted || !block || same(fitted, block)) return null;
    const state = `${label(fitted)}/${label(block)}`;
    if (this.claimed === state) return null;
    this.claimed = state;
    return { type: "resize", cols: fitted.cols, rows: fitted.rows, claim: true };
  }
}
