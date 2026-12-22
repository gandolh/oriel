import type { Exports, Ghostty, GhosttyTerminal } from "./binding.js";

/** A stored Kitty picture, decoded: `bytesPerPixel` is 3 for RGB and 4 for RGBA. */
export interface Picture {
  width: number;
  height: number;
  bytesPerPixel: 3 | 4;
  /** A view of the instance's memory, good only until the next call into it. */
  pixels: Buffer;
}

/** A place a picture is shown in, with the numbers its program gave (0 for each it left out). */
export interface Placement {
  imageId: number;
  /** Ghostty numbers a place its program gave no id from 0, apart from the ids programs give. */
  placementId: number;
  /** Its top-left cell, with rows counted from the top of the history; null for one drawn by placeholder cells. */
  at: { row: number; col: number } | null;
  xOffset: number;
  yOffset: number;
  sourceX: number;
  sourceY: number;
  sourceWidth: number;
  sourceHeight: number;
  columns: number;
  rows: number;
  z: number;
}

/** The Kitty pictures a terminal keeps for its active screen, and the places they are shown in. */
export class PictureStore {
  private readonly terminal: GhosttyTerminal;
  private readonly g: Ghostty;
  private readonly x: Exports;

  constructor(terminal: GhosttyTerminal) {
    this.terminal = terminal;
    this.g = terminal.g;
    this.x = terminal.x;
  }

  /** A number that changes whenever a picture or a place is added to the active screen or taken off it. */
  generation(): bigint {
    const key = this.g.enumValue("GhosttyKittyGraphicsData", "GENERATION");
    return this.g.withValue(8, (at) => {
      this.g.check("kitty_graphics_get GENERATION", this.x.ghostty_kitty_graphics_get(this.graphics(), key, at));
      return this.g.view().getBigUint64(at, true);
    });
  }

  has(id: number): boolean {
    return this.x.ghostty_kitty_graphics_image(this.graphics(), id) !== 0;
  }

  /** A picture of the active screen, or null when it has none with that id or its pixels never arrived. */
  read(id: number): Picture | null {
    const image = this.x.ghostty_kitty_graphics_image(this.graphics(), id);
    if (image === 0) return null;
    return this.g.withValue(8, (at) => {
      const get = (name: string): number => {
        const key = this.g.enumValue("GhosttyKittyGraphicsImageData", name);
        return this.x.ghostty_kitty_graphics_image_get(image, key, at);
      };
      const number = (name: string): number => {
        this.g.check(`kitty_graphics_image_get ${name}`, get(name));
        return this.g.view().getUint32(at, true);
      };
      const width = number("WIDTH");
      const height = number("HEIGHT");
      const bytesPerPixel = number("EXPECTED_LEN") / (width * height);
      if (bytesPerPixel !== 3 && bytesPerPixel !== 4) return null;
      if (get("PIXELS") !== 0) return null;
      const pointer = this.g.view().getUint32(at + this.g.offsetOf("GhosttyString", "ptr"), true);
      const length = this.g.view().getUint32(at + this.g.offsetOf("GhosttyString", "len"), true);
      return { width, height, bytesPerPixel, pixels: Buffer.from(this.g.bytes().buffer, pointer, length) };
    });
  }

  /**
   * Every place a picture is shown in on the active screen, its history included. One placed relative to another is
   * given where that puts it now, and left out while it is off the screen, where the library doesn't place it.
   */
  placements(): Placement[] {
    this.g.check(
      "kitty_graphics_placement_iterator_new",
      this.x.ghostty_kitty_graphics_placement_iterator_new(0, this.g.slotPointer()),
    );
    const iterator = this.g.takeOpaque();
    try {
      this.g.withValue(4, (at) => {
        this.g.view().setUint32(at, iterator, true);
        const key = this.g.enumValue("GhosttyKittyGraphicsData", "PLACEMENT_ITERATOR");
        this.g.check("kitty_graphics_get", this.x.ghostty_kitty_graphics_get(this.graphics(), key, at));
      });
      const found: Placement[] = [];
      while (this.x.ghostty_kitty_graphics_placement_next(iterator)) {
        const placement = this.placementAt(iterator);
        if (placement) found.push(placement);
      }
      return found;
    } finally {
      this.x.ghostty_kitty_graphics_placement_iterator_free(iterator);
    }
  }

  /** The active screen's picture storage. The handle is another one after a switch of screens. */
  private graphics(): number {
    return this.terminal.getU32("KITTY_GRAPHICS");
  }

  private placementAt(iterator: number): Placement | null {
    const number = (name: string): number =>
      this.g.withValue(4, (at) => {
        const key = this.g.enumValue("GhosttyKittyGraphicsPlacementData", name);
        const result = this.x.ghostty_kitty_graphics_placement_get(iterator, key, at);
        this.g.check(`kitty_graphics_placement_get ${name}`, result);
        return this.g.view().getInt32(at, true);
      });
    const imageId = number("IMAGE_ID") >>> 0;
    const at = number("IS_VIRTUAL") ? null : this.cellOf(iterator, imageId);
    if (at === undefined) return null;
    return {
      imageId,
      placementId: number("PLACEMENT_ID") >>> 0,
      at,
      xOffset: number("X_OFFSET") >>> 0,
      yOffset: number("Y_OFFSET") >>> 0,
      sourceX: number("SOURCE_X") >>> 0,
      sourceY: number("SOURCE_Y") >>> 0,
      sourceWidth: number("SOURCE_WIDTH") >>> 0,
      sourceHeight: number("SOURCE_HEIGHT") >>> 0,
      columns: number("COLUMNS") >>> 0,
      rows: number("ROWS") >>> 0,
      z: number("Z"),
    };
  }

  /** The top-left cell of the iterator's placement; undefined when it has scrolled out of the history. */
  private cellOf(iterator: number, imageId: number): { row: number; col: number } | undefined {
    const image = this.x.ghostty_kitty_graphics_image(this.graphics(), imageId);
    const noValue = this.g.enumValue("GhosttyResult", "NO_VALUE");
    return this.g.withValue(this.g.sizeOf("GhosttySelection"), (rect) => {
      const result = this.x.ghostty_kitty_graphics_placement_rect(iterator, image, this.terminal.handle, rect);
      if (result !== noValue) {
        this.g.check("kitty_graphics_placement_rect", result);
        const start = rect + this.g.offsetOf("GhosttySelection", "start");
        const screen = this.g.enumValue("GhosttyPointTag", "SCREEN");
        return this.g.withValue(this.g.sizeOf("GhosttyPointCoordinate"), (out) => {
          this.g.check(
            "terminal_point_from_grid_ref",
            this.x.ghostty_terminal_point_from_grid_ref(this.terminal.handle, start, screen, out),
          );
          return this.readPoint(out);
        });
      }
      const seen = this.x.ghostty_kitty_graphics_placement_viewport_pos(
        iterator,
        image,
        this.terminal.handle,
        rect,
        rect + 4,
      );
      if (seen === noValue) return undefined;
      this.g.check("kitty_graphics_placement_viewport_pos", seen);
      const col = this.g.view().getInt32(rect, true);
      const row = this.terminal.totalRows() - this.terminal.rows() + this.g.view().getInt32(rect + 4, true);
      return col < 0 || row < 0 ? undefined : { row, col };
    });
  }

  private readPoint(at: number): { row: number; col: number } {
    return {
      row: this.g.view().getUint32(at + this.g.offsetOf("GhosttyPointCoordinate", "y"), true),
      col: this.g.view().getUint16(at + this.g.offsetOf("GhosttyPointCoordinate", "x"), true),
    };
  }
}
