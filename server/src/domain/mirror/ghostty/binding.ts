import { z } from "zod";

/** A 64-bit argument, such as a row's packed value, crosses as a bigint. */
type WasmFunction = (...args: Array<number | bigint>) => number;

// Each export the binding calls, with the argument count its C signature gives it (include/ghostty/vt in
// ghostty-org/ghostty); checked when an instance is made, so a changed C API fails at start rather than mid-stream.
const ARITY = {
  ghostty_version: 0,
  ghostty_type_json: 0,
  ghostty_wasm_alloc: 1,
  ghostty_wasm_free: 2,
  ghostty_wasm_alloc_opaque: 0,
  ghostty_wasm_take_opaque: 1,
  ghostty_free: 3,
  ghostty_terminal_new: 4,
  ghostty_terminal_free: 1,
  ghostty_terminal_resize: 5,
  ghostty_terminal_set: 3,
  ghostty_terminal_get: 3,
  ghostty_terminal_vt_write: 3,
  ghostty_terminal_vt_write_until: 5,
  ghostty_terminal_grid_ref: 3,
  ghostty_terminal_point_from_grid_ref: 4,
  ghostty_terminal_continuation_alloc: 4,
  ghostty_snapshot_encode_alloc: 4,
  ghostty_snapshot_decoder_new_buf: 4,
  ghostty_snapshot_decoder_set: 3,
  ghostty_snapshot_decoder_get: 3,
  ghostty_snapshot_decoder_ready: 2,
  ghostty_snapshot_decoder_next: 1,
  ghostty_snapshot_decoder_free: 1,
  ghostty_formatter_terminal_new: 3,
  ghostty_formatter_set: 3,
  ghostty_formatter_format_alloc: 4,
  ghostty_formatter_free: 1,
  ghostty_grid_ref_row: 2,
  ghostty_row_get: 3,
  ghostty_kitty_graphics_get: 3,
  ghostty_kitty_graphics_image: 2,
  ghostty_kitty_graphics_image_get: 3,
  ghostty_kitty_graphics_placement_iterator_new: 2,
  ghostty_kitty_graphics_placement_iterator_free: 1,
  ghostty_kitty_graphics_placement_next: 1,
  ghostty_kitty_graphics_placement_get: 3,
  ghostty_kitty_graphics_placement_rect: 4,
  ghostty_kitty_graphics_placement_viewport_pos: 5,
} as const;

type ExportName = keyof typeof ARITY;
/** @internal */
export type Exports = Record<ExportName, WasmFunction>;

const fieldSchema = z.object({ offset: z.number().int(), size: z.number().int(), type: z.string() });
const typeJsonSchema = z.object({
  library_version: z.string(),
  commit: z.string(),
  abi: z.object({ pointer_size: z.number(), usize_size: z.number() }),
  types: z.record(
    z.string(),
    z.object({
      size: z.number().int(),
      values: z.record(z.string(), z.number().int()).optional(),
      fields: z.record(z.string(), fieldSchema).optional(),
    }),
  ),
});
type TypeJson = z.infer<typeof typeJsonSchema>;

/** A compiled ghostty-vt.wasm whose file, version and commit were checked against the vendored manifest. */
export interface GhosttyModule {
  readonly module: WebAssembly.Module;
  readonly version: string;
  readonly commit: string;
}

/** A call into libghostty answered with a result other than success: the instance itself is still sound. */
export class GhosttyError extends Error {
  readonly call: string;
  readonly result: string;

  constructor(call: string, result: string) {
    super(`${call} returned ${result}`);
    this.name = "GhosttyError";
    this.call = call;
    this.result = result;
  }
}

/** The extras of the VT formatter (formatter.h); a plain u32 in the type JSON, so its bits are written here. */
const EXTRA_PALETTE = 1 << 0;
const EXTRA_MODES = 1 << 1;
const EXTRA_TABSTOPS = 1 << 3;
const EXTRAS_ALL = 0xfff;
const FORMAT_VT_EXTRAS = EXTRAS_ALL & ~EXTRA_PALETTE;
/** The extras the formatter writes before the text; it writes every other one after it. */
const EXTRAS_BEFORE_TEXT = EXTRA_MODES | EXTRA_TABSTOPS;

/** Size options of a terminal, each a size_t (four bytes in wasm32). */
export type TerminalSizeOption =
  | "SCROLLBACK_MAX_LINES"
  | "SCROLLBACK_MAX_BYTES"
  | "APC_MAX_BYTES"
  | "APC_MAX_BYTES_KITTY"
  | "UNKNOWN_MAX_BYTES"
  | "CLIPBOARD_WRITE_MAX_BYTES"
  | "CONTINUATION_MAX_BYTES";

/** size_t's largest value, the C API's "no limit". */
export const NO_LIMIT = 0xffffffff;

/** A cell's size in pixels, which says how many cells a picture sent without a size in cells covers. */
export interface CellSize {
  width: number;
  height: number;
}

export interface DecodeOptions {
  /** The longest unfinished sequence the decoder restores into the parser. */
  maxContinuationBytes: number;
  /** Bytes of pictures each screen keeps; the decoder drops the oldest past it. */
  pictureBytes: number;
  /** Called once the screen is decoded and before any history page is, to set the terminal's own limits. */
  beforeHistory: (terminal: GhosttyTerminal) => void;
}

/** One WebAssembly instance of libghostty-vt. Every terminal it makes shares its linear memory. */
export class Ghostty {
  private readonly x: Exports;
  private readonly memory: WebAssembly.Memory;
  private types: TypeJson | null = null;
  private slot = 0;
  private scratch = 0;
  private scratchLength = 0;

  constructor(module: WebAssembly.Module) {
    const instance = new WebAssembly.Instance(module, {});
    const exports = instance.exports;
    const memory = exports["memory"];
    if (!(memory instanceof WebAssembly.Memory)) throw new Error("ghostty-vt.wasm exports no memory");
    this.memory = memory;
    const found: Partial<Exports> = {};
    for (const [name, arity] of Object.entries(ARITY) as Array<[ExportName, number]>) {
      const fn = exports[name];
      if (typeof fn !== "function") throw new Error(`ghostty-vt.wasm has no export ${name}`);
      if (fn.length !== arity) throw new Error(`${name} takes ${fn.length} arguments, the binding expects ${arity}`);
      found[name] = fn as WasmFunction;
    }
    this.x = found as Exports;
  }

  version(): string {
    return this.cstring(this.x.ghostty_version());
  }

  /** The library version and commit the module reports about itself, from its type description. */
  typeJson(): TypeJson {
    if (this.types) return this.types;
    const types = typeJsonSchema.parse(JSON.parse(this.cstring(this.x.ghostty_type_json())));
    if (types.abi.pointer_size !== 4 || types.abi.usize_size !== 4) throw new Error("ghostty-vt.wasm is not wasm32");
    this.types = types;
    return types;
  }

  /** Bytes of linear memory, which grows and never shrinks. */
  memoryBytes(): number {
    return this.memory.buffer.byteLength;
  }

  newTerminal(cols: number, rows: number): GhosttyTerminal {
    this.check("terminal_new", this.x.ghostty_terminal_new(0, this.slotPointer(), cols, rows));
    return new GhosttyTerminal(this, this.x, this.takeOpaque());
  }

  /**
   * Decodes a GHOSTSNP snapshot in stages: the screen first, then `beforeHistory` sets the terminal's limits, then
   * the history and the pictures a page and a picture at a time, so a history longer than the limit is never held
   * whole. Returns the terminal, the offset where the snapshot ended in `snapshot`, and the ids of its pictures.
   */
  decodeSnapshot(
    snapshot: Uint8Array,
    options: DecodeOptions,
  ): { terminal: GhosttyTerminal; end: number; pictureIds: number[] } {
    const length = Math.max(1, snapshot.length);
    const input = this.alloc(length);
    this.bytes().set(snapshot, input);
    let decoder = 0;
    let terminal: GhosttyTerminal | null = null;
    try {
      this.check(
        "snapshot_decoder_new_buf",
        this.x.ghostty_snapshot_decoder_new_buf(0, this.slotPointer(), input, snapshot.length),
      );
      decoder = this.takeOpaque();
      this.withValue(4, (at) => {
        this.view().setUint32(at, options.maxContinuationBytes, true);
        this.setDecoder(decoder, "MAX_CONTINUATION_BYTES", at);
      });
      this.withValue(1, (at) => {
        this.view().setUint8(at, 1);
        this.setDecoder(decoder, "RETAIN_CONTINUATION", at);
      });
      this.withValue(8, (at) => {
        this.view().setBigUint64(at, BigInt(options.pictureBytes), true);
        this.setDecoder(decoder, "KITTY_IMAGE_STORAGE_LIMIT", at);
      });
      this.check("snapshot_decoder_ready", this.x.ghostty_snapshot_decoder_ready(decoder, this.slotPointer()));
      terminal = new GhosttyTerminal(this, this.x, this.takeOpaque());
      options.beforeHistory(terminal);
      const noValue = this.enumValue("GhosttyResult", "NO_VALUE");
      const pictureId = this.enumValue("GhosttySnapshotDecoderData", "PROGRESS_IMAGE_ID");
      const pictureIds = new Set<number>();
      for (;;) {
        const result = this.x.ghostty_snapshot_decoder_next(decoder);
        if (result === noValue) break;
        this.check("snapshot_decoder_next", result);
        this.withValue(4, (at) => {
          const isPicture = this.x.ghostty_snapshot_decoder_get(decoder, pictureId, at) === 0;
          if (isPicture) pictureIds.add(this.view().getUint32(at, true));
        });
      }
      const end = this.withValue(4, (at) => {
        const key = this.enumValue("GhosttySnapshotDecoderData", "SOURCE_OFFSET");
        this.check("snapshot_decoder_get SOURCE_OFFSET", this.x.ghostty_snapshot_decoder_get(decoder, key, at));
        return this.view().getUint32(at, true);
      });
      return { terminal, end, pictureIds: [...pictureIds] };
    } catch (err) {
      terminal?.free();
      throw err;
    } finally {
      if (decoder) this.x.ghostty_snapshot_decoder_free(decoder);
      this.free(input, length);
    }
  }

  /** @internal Raises a GhosttyError for any result but success. */
  check(call: string, result: number): void {
    if (result === 0) return;
    const names = this.typeJson().types["GhosttyResult"]?.values ?? {};
    const name = Object.entries(names).find(([, value]) => value === result)?.[0] ?? `result ${result}`;
    throw new GhosttyError(call, name);
  }

  /** @internal An enum's value, read from the type JSON rather than copied here. */
  enumValue(type: string, name: string): number {
    const value = this.typeJson().types[type]?.values?.[name];
    if (value === undefined) throw new Error(`ghostty-vt.wasm has no ${type}.${name}`);
    return value;
  }

  /** @internal Where a struct's field starts, read from the type JSON. */
  offsetOf(type: string, field: string): number {
    const found = this.typeJson().types[type]?.fields?.[field];
    if (!found) throw new Error(`ghostty-vt.wasm has no ${type}.${field}`);
    return found.offset;
  }

  /** @internal */
  sizeOf(type: string): number {
    const found = this.typeJson().types[type];
    if (!found) throw new Error(`ghostty-vt.wasm has no ${type}`);
    return found.size;
  }

  /** @internal Views are made afresh for each use: any call may grow the memory and detach the old buffer. */
  view(): DataView {
    return new DataView(this.memory.buffer);
  }

  /** @internal */
  bytes(): Uint8Array {
    return new Uint8Array(this.memory.buffer);
  }

  /** @internal */
  alloc(length: number): number {
    const pointer = this.x.ghostty_wasm_alloc(length);
    if (pointer === 0) throw new GhosttyError(`wasm_alloc(${length})`, "OUT_OF_MEMORY");
    return pointer;
  }

  /** @internal */
  free(pointer: number, length: number): void {
    this.x.ghostty_wasm_free(pointer, length);
  }

  /** @internal Runs `use` with `length` bytes of scratch memory, freed after. */
  withValue<T>(length: number, use: (at: number) => T): T {
    const at = this.alloc(length);
    try {
      this.bytes().fill(0, at, at + length);
      return use(at);
    } finally {
      this.free(at, length);
    }
  }

  /** @internal A buffer kept for writes, grown to the largest chunk written so far. */
  scratchFor(length: number): number {
    if (length > this.scratchLength) {
      if (this.scratch) this.free(this.scratch, this.scratchLength);
      this.scratch = 0;
      this.scratchLength = 0;
      const size = Math.max(length, 65_536);
      this.scratch = this.alloc(size);
      this.scratchLength = size;
    }
    return this.scratch;
  }

  /** @internal Copies out bytes the library allocated (`*_alloc` calls) and frees them. */
  takeAllocated(call: string, run: (out: number, outLength: number) => number): Buffer {
    return this.withValue(8, (out) => {
      this.check(call, run(out, out + 4));
      const pointer = this.view().getUint32(out, true);
      const length = this.view().getUint32(out + 4, true);
      const copy = Buffer.from(this.bytes().subarray(pointer, pointer + length));
      if (pointer) this.x.ghostty_free(0, pointer, length);
      return copy;
    });
  }

  /** @internal The slot every `*_new` call writes its handle into. */
  slotPointer(): number {
    if (!this.slot) this.slot = this.x.ghostty_wasm_alloc_opaque();
    return this.slot;
  }

  /** @internal */
  takeOpaque(): number {
    return this.x.ghostty_wasm_take_opaque(this.slotPointer());
  }

  private setDecoder(decoder: number, name: string, at: number): void {
    const option = this.enumValue("GhosttySnapshotDecoderOption", name);
    this.check(`snapshot_decoder_set ${name}`, this.x.ghostty_snapshot_decoder_set(decoder, option, at));
  }

  private cstring(pointer: number): string {
    const bytes = this.bytes();
    const end = bytes.indexOf(0, pointer);
    return new TextDecoder().decode(bytes.subarray(pointer, end < 0 ? pointer : end));
  }
}

/** One terminal in a Ghostty instance. Free it before dropping it, or its memory stays taken in the instance. */
export class GhosttyTerminal {
  /** @internal */
  readonly g: Ghostty;
  /** @internal */
  readonly x: Exports;
  /** @internal */
  readonly handle: number;
  private formatters = new Map<string, number>();
  private freed = false;

  constructor(g: Ghostty, x: Exports, handle: number) {
    this.g = g;
    this.x = x;
    this.handle = handle;
  }

  /** Program bytes, as a terminal reads them. Never refuses: the parser takes whatever comes. */
  write(data: Uint8Array): void {
    if (data.length === 0) return;
    const at = this.g.scratchFor(data.length);
    this.g.bytes().set(data, at);
    this.x.ghostty_terminal_vt_write(this.handle, at, data.length);
  }

  /**
   * Writes up to and including the byte that starts, or ends, the next APC string, as the terminal's own parser
   * finds it. Returns how many bytes that took, or null when it wrote all of `data` and met none.
   */
  writeUntilApc(boundary: "APC_START" | "APC_END", data: Uint8Array): number | null {
    if (data.length === 0) return null;
    const flag = this.g.enumValue("GhosttyTerminalBoundary", boundary);
    const at = this.g.scratchFor(data.length);
    this.g.bytes().set(data, at);
    const size = this.g.sizeOf("GhosttyTerminalWriteStop");
    return this.g.withValue(size, (stop) => {
      this.g.view().setUint32(stop + this.g.offsetOf("GhosttyTerminalWriteStop", "size"), size, true);
      const result = this.x.ghostty_terminal_vt_write_until(this.handle, at, data.length, flag, stop);
      if (result === this.g.enumValue("GhosttyResult", "NO_VALUE")) return null;
      this.g.check("terminal_vt_write_until", result);
      return this.g.view().getUint32(stop + this.g.offsetOf("GhosttyTerminalWriteStop", "consumed"), true);
    });
  }

  resize(cols: number, rows: number, cell: CellSize): void {
    this.g.check("terminal_resize", this.x.ghostty_terminal_resize(this.handle, cols, rows, cell.width, cell.height));
  }

  /** The size of the whole grid in pixels, as the last resize or the snapshot gave it. */
  pixelSize(): { width: number; height: number } {
    return { width: this.getU32("WIDTH_PX"), height: this.getU32("HEIGHT_PX") };
  }

  setSize(name: TerminalSizeOption, value: number): void {
    const option = this.g.enumValue("GhosttyTerminalOption", name);
    this.g.withValue(4, (at) => {
      this.g.view().setUint32(at, value, true);
      this.g.check(`terminal_set ${name}`, this.x.ghostty_terminal_set(this.handle, option, at));
    });
  }

  /** The most bytes of decoded pictures each of the two screens keeps; past it, the oldest go first. */
  setPictureBytes(value: number): void {
    const option = this.g.enumValue("GhosttyTerminalOption", "KITTY_IMAGE_STORAGE_LIMIT");
    this.g.withValue(8, (at) => {
      this.g.view().setBigUint64(at, BigInt(value), true);
      this.g.check("terminal_set KITTY_IMAGE_STORAGE_LIMIT", this.x.ghostty_terminal_set(this.handle, option, at));
    });
  }

  cols(): number {
    return this.getU16("COLS");
  }

  rows(): number {
    return this.getU16("ROWS");
  }

  /** Whether the alternate screen, as full-screen programs draw on, is the active one. */
  alternate(): boolean {
    const screen = this.get("ACTIVE_SCREEN", 4, (view, at) => view.getInt32(at, true));
    return screen === this.g.enumValue("GhosttyTerminalScreen", "ALTERNATE");
  }

  /** The bytes of an unfinished sequence or character, empty at ground, null when they weren't kept. */
  continuation(): Buffer | null {
    try {
      return this.g.takeAllocated("terminal_continuation_alloc", (out, outLength) =>
        this.x.ghostty_terminal_continuation_alloc(this.handle, 0, out, outLength),
      );
    } catch (err) {
      if (err instanceof GhosttyError) return null;
      throw err;
    }
  }

  encodeSnapshot(): Buffer {
    return this.g.takeAllocated("snapshot_encode_alloc", (out, outLength) =>
      this.x.ghostty_snapshot_encode_alloc(this.handle, 0, out, outLength),
    );
  }

  /** The screen and history as VT a fresh terminal draws: every extra but the palette, soft-wrapped rows joined. */
  formatVt(): Buffer {
    return this.format("vt");
  }

  /** What formatVt() writes before the text and after it, so the rows between can be written in parts. */
  formatFrame(): { before: Buffer; after: Buffer } {
    const cell = this.formatPart([0, 0], [0, 0], 0);
    const opened = this.formatPart([0, 0], [0, 0], EXTRAS_BEFORE_TEXT);
    const whole = this.formatPart([0, 0], [0, 0], FORMAT_VT_EXTRAS);
    return { before: opened.subarray(0, opened.length - cell.length), after: whole.subarray(opened.length) };
  }

  /**
   * The text of whole rows as formatVt() writes them, counted from the top of the history. It leaves the cursor on
   * the last one. That row has to end its line: a line cut in two loses the blanks at the cut.
   */
  formatRows(from: number, to: number): Buffer {
    return this.formatPart([from, 0], [to, this.cols() - 1], 0);
  }

  /** The last row of the line that `row` is a part of, following rows that soft-wrap into the next. */
  lineEnd(row: number): number {
    const last = this.totalRows() - 1;
    let at = row;
    while (at < last && this.wraps(at)) at += 1;
    return at;
  }

  /** The rows of the active screen, its history included. */
  totalRows(): number {
    return this.getU32("TOTAL_ROWS");
  }

  /** The screen and history as plain text, one line per row, trailing blanks trimmed, soft-wrapped rows apart. */
  formatPlain(): string {
    return this.format("plain").toString("utf8");
  }

  free(): void {
    if (this.freed) return;
    this.freed = true;
    for (const formatter of this.formatters.values()) this.x.ghostty_formatter_free(formatter);
    this.formatters.clear();
    this.x.ghostty_terminal_free(this.handle);
  }

  /** Writes a reference to a cell, by its row from the top of the history, at `out`. */
  private gridRef(row: number, col: number, out: number): void {
    const value = this.g.offsetOf("GhosttyPoint", "value");
    this.g.withValue(this.g.sizeOf("GhosttyPoint"), (point) => {
      const view = this.g.view();
      const screen = this.g.enumValue("GhosttyPointTag", "SCREEN");
      view.setInt32(point + this.g.offsetOf("GhosttyPoint", "tag"), screen, true);
      view.setUint16(point + value + this.g.offsetOf("GhosttyPointCoordinate", "x"), col, true);
      view.setUint32(point + value + this.g.offsetOf("GhosttyPointCoordinate", "y"), row, true);
      this.g.check("terminal_grid_ref", this.x.ghostty_terminal_grid_ref(this.handle, point, out));
    });
  }

  private wraps(row: number): boolean {
    const wrap = this.g.enumValue("GhosttyRowData", "WRAP");
    return this.g.withValue(this.g.sizeOf("GhosttyGridRef") + 8, (at) => {
      const out = at + this.g.sizeOf("GhosttyGridRef");
      this.gridRef(row, 0, at);
      this.g.check("grid_ref_row", this.x.ghostty_grid_ref_row(at, out));
      this.g.check("row_get WRAP", this.x.ghostty_row_get(this.g.view().getBigUint64(out, true), wrap, out));
      return this.g.view().getUint8(out) !== 0;
    });
  }

  private format(emit: "vt" | "plain"): Buffer {
    const formatter = this.formatter(emit, emit);
    return this.runFormatter(formatter);
  }

  /** The cells from one to another, each `[row, col]` from the top of the history, as VT with these extras. */
  private formatPart(from: [number, number], to: [number, number], extras: number): Buffer {
    const formatter = this.formatter("part", "vt");
    const size = this.g.sizeOf("GhosttySelection");
    this.g.withValue(size, (selection) => {
      this.gridRef(...from, selection + this.g.offsetOf("GhosttySelection", "start"));
      this.gridRef(...to, selection + this.g.offsetOf("GhosttySelection", "end"));
      this.setFormatter(formatter, "SELECTION", selection);
    });
    this.g.withValue(4, (at) => {
      this.g.view().setUint32(at, extras, true);
      this.setFormatter(formatter, "EXTRAS", at);
    });
    return this.runFormatter(formatter);
  }

  private runFormatter(formatter: number): Buffer {
    return this.g.takeAllocated("formatter_format_alloc", (out, outLength) =>
      this.x.ghostty_formatter_format_alloc(formatter, 0, out, outLength),
    );
  }

  private setFormatter(formatter: number, name: string, at: number): void {
    const option = this.g.enumValue("GhosttyFormatterOption", name);
    this.g.check(`formatter_set ${name}`, this.x.ghostty_formatter_set(formatter, option, at));
  }

  private formatter(use: "vt" | "plain" | "part", emit: "vt" | "plain"): number {
    const existing = this.formatters.get(use);
    if (existing !== undefined) return existing;
    this.g.check("formatter_terminal_new", this.x.ghostty_formatter_terminal_new(0, this.g.slotPointer(), this.handle));
    const formatter = this.g.takeOpaque();
    this.formatters.set(use, formatter);
    const set = (name: string, size: number, write: (view: DataView, at: number) => void): void => {
      this.g.withValue(size, (at) => {
        write(this.g.view(), at);
        this.setFormatter(formatter, name, at);
      });
    };
    const format = this.g.enumValue("GhosttyFormatterFormat", emit.toUpperCase());
    set("EMIT", 4, (view, at) => view.setInt32(at, format, true));
    set("TRIM", 1, (view, at) => view.setUint8(at, emit === "plain" ? 1 : 0));
    if (emit === "vt") {
      set("UNWRAP", 1, (view, at) => view.setUint8(at, 1));
      set("EXTRAS", 4, (view, at) => view.setUint32(at, FORMAT_VT_EXTRAS, true));
    }
    return formatter;
  }

  private getU16(name: string): number {
    return this.get(name, 2, (view, at) => view.getUint16(at, true));
  }

  /** @internal */
  getU32(name: string): number {
    return this.get(name, 4, (view, at) => view.getUint32(at, true));
  }

  private get<T>(name: string, size: number, read: (view: DataView, at: number) => T): T {
    const data = this.g.enumValue("GhosttyTerminalData", name);
    return this.g.withValue(size, (at) => {
      this.g.check(`terminal_get ${name}`, this.x.ghostty_terminal_get(this.handle, data, at));
      return read(this.g.view(), at);
    });
  }
}
