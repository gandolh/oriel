import { z } from "zod";

type WasmFunction = (...args: number[]) => number;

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
} as const;

type ExportName = keyof typeof ARITY;
type Exports = Record<ExportName, WasmFunction>;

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
const EXTRAS_ALL = 0xfff;
const FORMAT_VT_EXTRAS = EXTRAS_ALL & ~EXTRA_PALETTE;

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

export interface DecodeOptions {
  /** The longest unfinished sequence the decoder restores into the parser. */
  maxContinuationBytes: number;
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
   * the history a page at a time, so a history longer than the limit is never held whole. Returns the terminal and
   * the offset where the snapshot ended in `snapshot`.
   */
  decodeSnapshot(snapshot: Uint8Array, options: DecodeOptions): { terminal: GhosttyTerminal; end: number } {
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
      this.check("snapshot_decoder_ready", this.x.ghostty_snapshot_decoder_ready(decoder, this.slotPointer()));
      terminal = new GhosttyTerminal(this, this.x, this.takeOpaque());
      options.beforeHistory(terminal);
      const noValue = this.enumValue("GhosttyResult", "NO_VALUE");
      for (;;) {
        const result = this.x.ghostty_snapshot_decoder_next(decoder);
        if (result === noValue) break;
        this.check("snapshot_decoder_next", result);
      }
      const end = this.withValue(4, (at) => {
        const key = this.enumValue("GhosttySnapshotDecoderData", "SOURCE_OFFSET");
        this.check("snapshot_decoder_get SOURCE_OFFSET", this.x.ghostty_snapshot_decoder_get(decoder, key, at));
        return this.view().getUint32(at, true);
      });
      return { terminal, end };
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
  private readonly g: Ghostty;
  private readonly x: Exports;
  private readonly handle: number;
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

  resize(cols: number, rows: number): void {
    this.g.check("terminal_resize", this.x.ghostty_terminal_resize(this.handle, cols, rows, 0, 0));
  }

  setSize(name: TerminalSizeOption, value: number): void {
    const option = this.g.enumValue("GhosttyTerminalOption", name);
    this.g.withValue(4, (at) => {
      this.g.view().setUint32(at, value, true);
      this.g.check(`terminal_set ${name}`, this.x.ghostty_terminal_set(this.handle, option, at));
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

  private format(emit: "vt" | "plain"): Buffer {
    const formatter = this.formatter(emit);
    return this.g.takeAllocated("formatter_format_alloc", (out, outLength) =>
      this.x.ghostty_formatter_format_alloc(formatter, 0, out, outLength),
    );
  }

  private formatter(emit: "vt" | "plain"): number {
    const existing = this.formatters.get(emit);
    if (existing !== undefined) return existing;
    this.g.check("formatter_terminal_new", this.x.ghostty_formatter_terminal_new(0, this.g.slotPointer(), this.handle));
    const formatter = this.g.takeOpaque();
    this.formatters.set(emit, formatter);
    const set = (name: string, size: number, write: (view: DataView, at: number) => void): void => {
      const option = this.g.enumValue("GhosttyFormatterOption", name);
      this.g.withValue(size, (at) => {
        write(this.g.view(), at);
        this.g.check(`formatter_set ${name}`, this.x.ghostty_formatter_set(formatter, option, at));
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

  private get<T>(name: string, size: number, read: (view: DataView, at: number) => T): T {
    const data = this.g.enumValue("GhosttyTerminalData", name);
    return this.g.withValue(size, (at) => {
      this.g.check(`terminal_get ${name}`, this.x.ghostty_terminal_get(this.handle, data, at));
      return read(this.g.view(), at);
    });
  }
}
