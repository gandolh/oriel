// A binding written by hand for Ghostty's prebuilt ghostty-vt.wasm: the C API of include/ghostty/vt, called
// through the module's exports. Enum values and struct layouts come from ghostty_type_json(), not from constants
// copied here. One Ghostty is one WebAssembly instance; terminals made by it share its linear memory.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

type Fn = (...args: number[]) => number;
type Field = { offset: number; size: number; type: string };
type TypeEntry = { kind: string; size: number; values?: Record<string, number>; fields?: Record<string, Field> };
export type TypeJson = {
  library_version: string;
  commit: string;
  abi: { pointer_size: number; usize_size: number; max_alignment: number };
  types: Record<string, TypeEntry>;
};

export type GhosttyModule = { module: WebAssembly.Module; path: string; bytes: number; sha256: string };

export function compileGhostty(path: string): GhosttyModule {
  const file = readFileSync(path);
  return {
    module: new WebAssembly.Module(file),
    path,
    bytes: file.length,
    sha256: createHash("sha256").update(file).digest("hex"),
  };
}

export class GhosttyError extends Error {
  constructor(
    readonly call: string,
    readonly result: number,
    readonly resultName: string,
  ) {
    super(`${call} returned ${resultName} (${result})`);
  }
}

// The arity each export must have; checked when an instance is made, so a changed C API fails loudly.
const ARITY: Record<string, number> = {
  ghostty_version: 0,
  ghostty_type_json: 0,
  ghostty_build_info: 2,
  ghostty_wasm_alloc: 1,
  ghostty_wasm_free: 2,
  ghostty_wasm_alloc_opaque: 0,
  ghostty_wasm_free_opaque: 1,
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
  ghostty_snapshot_decoder_decode: 2,
  ghostty_snapshot_decoder_ready: 2,
  ghostty_snapshot_decoder_next: 1,
  ghostty_snapshot_decoder_free: 1,
  ghostty_formatter_terminal_new: 3,
  ghostty_formatter_set: 3,
  ghostty_formatter_format_alloc: 4,
  ghostty_formatter_free: 1,
};

export type FormatOptions = { emit?: "plain" | "vt" | "html"; extras?: number; trim?: boolean; unwrap?: boolean };
export type DecodeOptions = {
  maxContinuationBytes?: number;
  retainContinuation?: boolean;
  compressHistory?: boolean;
  kittyImageStorageLimit?: bigint;
  // Staged decode: the screen first (ready), then these scrollback limits, then the history a page at a time.
  limits?: { lines?: number; bytes?: number };
};
export type Decoded = { term: Terminal; sourceOffset: number; ms: number };

export class Ghostty {
  readonly x: Record<string, Fn>;
  readonly memory: WebAssembly.Memory;
  readonly types: TypeJson;
  private scratch = 0;
  private scratchLen = 0;
  slotPtr = 0;

  constructor(readonly mod: GhosttyModule) {
    const instance = new WebAssembly.Instance(mod.module, {});
    this.x = instance.exports as unknown as Record<string, Fn>;
    this.memory = instance.exports.memory as WebAssembly.Memory;
    for (const [name, arity] of Object.entries(ARITY)) {
      const fn = this.x[name];
      if (typeof fn !== "function") throw new Error(`the module has no export ${name}`);
      if (fn.length !== arity) throw new Error(`${name} takes ${fn.length} arguments, the binding expects ${arity}`);
    }
    this.types = JSON.parse(this.cstring(this.x.ghostty_type_json!())) as TypeJson;
    if (this.types.abi.pointer_size !== 4 || this.types.abi.usize_size !== 4) throw new Error("expected wasm32");
    this.slotPtr = this.x.ghostty_wasm_alloc_opaque!();
  }

  // Every view is made from the current buffer: any call may grow the memory and detach the old one.
  view(): DataView {
    return new DataView(this.memory.buffer);
  }
  u8(): Uint8Array {
    return new Uint8Array(this.memory.buffer);
  }

  cstring(ptr: number): string {
    const bytes = this.u8();
    let end = ptr;
    while (bytes[end] !== 0) end++;
    return new TextDecoder().decode(bytes.subarray(ptr, end));
  }

  enumValue(type: string, name: string): number {
    const value = this.types.types[type]?.values?.[name];
    if (value === undefined) throw new Error(`no ${type}.${name} in ghostty_type_json`);
    return value;
  }

  struct(type: string): { size: number; fields: Record<string, Field> } {
    const entry = this.types.types[type];
    if (!entry?.fields) throw new Error(`no struct ${type} in ghostty_type_json`);
    return { size: entry.size, fields: entry.fields };
  }

  check(call: string, result: number): void {
    if (result === 0) return;
    const names = this.types.types.GhosttyResult?.values ?? {};
    const name = Object.entries(names).find(([, v]) => v === result)?.[0] ?? "UNKNOWN";
    throw new GhosttyError(call, result, name);
  }

  alloc(len: number): number {
    const ptr = this.x.ghostty_wasm_alloc!(len);
    if (ptr === 0) throw new Error(`ghostty_wasm_alloc(${len}) failed`);
    return ptr;
  }
  free(ptr: number, len: number): void {
    this.x.ghostty_wasm_free!(ptr, len);
  }

  // A buffer kept for writes, grown to the largest chunk written so far.
  scratchFor(len: number): number {
    if (len > this.scratchLen) {
      if (this.scratch) this.free(this.scratch, this.scratchLen);
      this.scratchLen = Math.max(len, 65536);
      this.scratch = this.alloc(this.scratchLen);
    }
    return this.scratch;
  }

  takeOpaque(): number {
    return this.x.ghostty_wasm_take_opaque!(this.slotPtr);
  }

  version(): string {
    return this.cstring(this.x.ghostty_version!());
  }

  buildInfo(): Record<string, string | number | boolean> {
    const out = this.alloc(16);
    const info: Record<string, string | number | boolean> = {};
    const kinds: Record<string, "bool" | "usize" | "string" | "optimize"> = {
      SIMD: "bool",
      KITTY_GRAPHICS: "bool",
      TMUX_CONTROL_MODE: "bool",
      OPTIMIZE: "optimize",
      VERSION_STRING: "string",
      VERSION_BUILD: "string",
      FEATURE_SNAPSHOT: "bool",
      FEATURE_FORMATTER: "bool",
    };
    const modes = this.types.types.GhosttyOptimizeMode?.values ?? {};
    for (const [name, kind] of Object.entries(kinds)) {
      this.check(`build_info ${name}`, this.x.ghostty_build_info!(this.enumValue("GhosttyBuildInfo", name), out));
      const v = this.view();
      if (kind === "bool") info[name] = v.getUint8(out) !== 0;
      else if (kind === "usize") info[name] = v.getUint32(out, true);
      else if (kind === "optimize")
        info[name] = Object.entries(modes).find(([, m]) => m === v.getInt32(out, true))?.[0] ?? v.getInt32(out, true);
      else {
        const ptr = v.getUint32(out, true);
        const len = v.getUint32(out + 4, true);
        info[name] = new TextDecoder().decode(this.u8().subarray(ptr, ptr + len));
      }
    }
    this.free(out, 16);
    return info;
  }

  newTerminal(cols: number, rows: number): Terminal {
    this.check("terminal_new", this.x.ghostty_terminal_new!(0, this.slotPtr, cols, rows));
    return new Terminal(this, this.takeOpaque());
  }

  decodeSnapshot(snapshot: Uint8Array, options: DecodeOptions = {}): Decoded {
    const ptr = this.alloc(Math.max(1, snapshot.length));
    this.u8().set(snapshot, ptr);
    const start = performance.now();
    let decoder = 0;
    try {
      this.check("decoder_new_buf", this.x.ghostty_snapshot_decoder_new_buf!(0, this.slotPtr, ptr, snapshot.length));
      decoder = this.takeOpaque();
      const value = this.alloc(8);
      const set = (name: string, write: (v: DataView) => void): void => {
        write(this.view());
        const option = this.enumValue("GhosttySnapshotDecoderOption", name);
        this.check(`decoder_set ${name}`, this.x.ghostty_snapshot_decoder_set!(decoder, option, value));
      };
      if (options.maxContinuationBytes !== undefined)
        set("MAX_CONTINUATION_BYTES", (v) => v.setUint32(value, options.maxContinuationBytes!, true));
      if (options.retainContinuation !== undefined)
        set("RETAIN_CONTINUATION", (v) => v.setUint8(value, options.retainContinuation ? 1 : 0));
      if (options.compressHistory !== undefined)
        set("COMPRESS_HISTORY", (v) => v.setUint8(value, options.compressHistory ? 1 : 0));
      if (options.kittyImageStorageLimit !== undefined)
        set("KITTY_IMAGE_STORAGE_LIMIT", (v) => v.setBigUint64(value, options.kittyImageStorageLimit!, true));
      let term: Terminal;
      if (options.limits) {
        this.check("decoder_ready", this.x.ghostty_snapshot_decoder_ready!(decoder, this.slotPtr));
        term = new Terminal(this, this.takeOpaque());
        if (options.limits.bytes !== undefined) term.setSize("SCROLLBACK_MAX_BYTES", options.limits.bytes);
        if (options.limits.lines !== undefined) term.setSize("SCROLLBACK_MAX_LINES", options.limits.lines);
        const noValue = this.enumValue("GhosttyResult", "NO_VALUE");
        for (;;) {
          const result = this.x.ghostty_snapshot_decoder_next!(decoder);
          if (result === noValue) break;
          this.check("decoder_next", result);
        }
      } else {
        this.check("decoder_decode", this.x.ghostty_snapshot_decoder_decode!(decoder, this.slotPtr));
        term = new Terminal(this, this.takeOpaque());
      }
      const key = this.enumValue("GhosttySnapshotDecoderData", "SOURCE_OFFSET");
      this.check("decoder_get SOURCE_OFFSET", this.x.ghostty_snapshot_decoder_get!(decoder, key, value));
      const sourceOffset = this.view().getUint32(value, true);
      this.free(value, 8);
      return { term, sourceOffset, ms: performance.now() - start };
    } finally {
      if (decoder) this.x.ghostty_snapshot_decoder_free!(decoder);
      this.free(ptr, Math.max(1, snapshot.length));
    }
  }

  memoryBytes(): number {
    return this.memory.buffer.byteLength;
  }
}

// Extras for VT output, from formatter.h (GhosttyFormatterExtras is a plain u32 alias in the type JSON).
export const EXTRAS_ALL = 0xfff;

export class Terminal {
  private formatter = 0;
  private formatterKey = "";

  constructor(
    readonly g: Ghostty,
    readonly handle: number,
  ) {}

  write(bytes: Uint8Array): void {
    const ptr = this.g.scratchFor(bytes.length);
    this.g.u8().set(bytes, ptr);
    this.g.x.ghostty_terminal_vt_write!(this.handle, ptr, bytes.length);
  }

  resize(cols: number, rows: number, cellWidth = 0, cellHeight = 0): void {
    this.g.check("terminal_resize", this.g.x.ghostty_terminal_resize!(this.handle, cols, rows, cellWidth, cellHeight));
  }

  private setRaw(name: string, size: number, write: (v: DataView, at: number) => void, nullValue = false): void {
    const option = this.g.enumValue("GhosttyTerminalOption", name);
    if (nullValue) {
      this.g.check(`terminal_set ${name}`, this.g.x.ghostty_terminal_set!(this.handle, option, 0));
      return;
    }
    const at = this.g.alloc(size);
    write(this.g.view(), at);
    try {
      this.g.check(`terminal_set ${name}`, this.g.x.ghostty_terminal_set!(this.handle, option, at));
    } finally {
      this.g.free(at, size);
    }
  }

  // size_t options (wasm32: four bytes). Infinity sets SIZE_MAX, the C API's "no limit".
  setSize(name: string, value: number): void {
    this.setRaw(name, 4, (v, at) => v.setUint32(at, value === Infinity ? 0xffffffff : value, true));
  }
  setU64(name: string, value: bigint): void {
    this.setRaw(name, 8, (v, at) => v.setBigUint64(at, value, true));
  }
  setBool(name: string, value: boolean): void {
    this.setRaw(name, 1, (v, at) => v.setUint8(at, value ? 1 : 0));
  }
  restoreDefault(name: string): void {
    this.setRaw(name, 0, () => undefined, true);
  }

  private getRaw<T>(name: string, size: number, read: (v: DataView, at: number) => T): T | null {
    const data = this.g.enumValue("GhosttyTerminalData", name);
    const at = this.g.alloc(size);
    try {
      const result = this.g.x.ghostty_terminal_get!(this.handle, data, at);
      if (result === this.g.enumValue("GhosttyResult", "NO_VALUE")) return null;
      this.g.check(`terminal_get ${name}`, result);
      return read(this.g.view(), at);
    } finally {
      this.g.free(at, size);
    }
  }
  getU16(name: string): number {
    return this.getRaw(name, 2, (v, at) => v.getUint16(at, true)) ?? -1;
  }
  getSize(name: string): number | null {
    return this.getRaw(name, 4, (v, at) => v.getUint32(at, true));
  }
  getBool(name: string): boolean {
    return this.getRaw(name, 1, (v, at) => v.getUint8(at) !== 0) ?? false;
  }
  getU8(name: string): number {
    return this.getRaw(name, 1, (v, at) => v.getUint8(at)) ?? -1;
  }

  // Reads a struct the caller sizes or keys first (a sized struct's `size`, a mode's number).
  private getStruct<T>(name: string, type: string, prefill: (v: DataView, at: number, f: Record<string, Field>) => void, read: (v: DataView, at: number, f: Record<string, Field>) => T): T {
    const { size, fields } = this.g.struct(type);
    const at = this.g.alloc(size);
    try {
      this.g.u8().fill(0, at, at + size);
      prefill(this.g.view(), at, fields);
      this.g.check(`terminal_get ${name}`, this.g.x.ghostty_terminal_get!(this.handle, this.g.enumValue("GhosttyTerminalData", name), at));
      return read(this.g.view(), at, fields);
    } finally {
      this.g.free(at, size);
    }
  }

  mode(value: number, ansi = false): boolean {
    const packed = (value & 0x7fff) | (ansi ? 0x8000 : 0);
    return this.getStruct(
      "MODE",
      "GhosttyTerminalModeConfig",
      (v, at, f) => v.setUint16(at + f.mode!.offset, packed, true),
      (v, at, f) => v.getUint8(at + f.value!.offset) !== 0,
    );
  }

  state(): {
    cols: number;
    rows: number;
    cursorX: number;
    cursorY: number;
    alternate: boolean;
    cursorVisible: boolean;
    kittyKeyboardFlags: number;
    totalRows: number | null;
    scrollbackRows: number | null;
    ground: boolean;
    processingError: boolean;
  } {
    return {
      cols: this.getU16("COLS"),
      rows: this.getU16("ROWS"),
      cursorX: this.getU16("CURSOR_X"),
      cursorY: this.getU16("CURSOR_Y"),
      alternate:
        this.getRaw("ACTIVE_SCREEN", 4, (v, at) => v.getInt32(at, true)) ===
        this.g.enumValue("GhosttyTerminalScreen", "ALTERNATE"),
      cursorVisible: this.getBool("CURSOR_VISIBLE"),
      kittyKeyboardFlags: this.getU8("KITTY_KEYBOARD_FLAGS"),
      totalRows: this.getSize("TOTAL_ROWS"),
      scrollbackRows: this.getSize("SCROLLBACK_ROWS"),
      ground: this.getBool("VT_GROUND"),
      processingError: this.getBool("VT_PROCESSING_ERROR"),
    };
  }

  memoryUsage(): Record<string, number | boolean> {
    const size = this.g.struct("GhosttyTerminalMemoryUsage").size;
    return this.getStruct(
      "MEMORY_USAGE",
      "GhosttyTerminalMemoryUsage",
      (v, at, f) => v.setUint32(at + f.size!.offset, size, true),
      (v, at, f) => {
        const out: Record<string, number | boolean> = {};
        for (const [name, field] of Object.entries(f)) {
          if (name === "size") continue;
          out[name] = field.type === "bool" ? v.getUint8(at + field.offset) !== 0 : Number(v.getBigUint64(at + field.offset, true));
        }
        return out;
      },
    );
  }

  // The bytes of an unfinished sequence or character, or null when tracking is off or the bytes are unknown.
  continuation(): Uint8Array | null {
    const out = this.g.alloc(8);
    try {
      const result = this.g.x.ghostty_terminal_continuation_alloc!(this.handle, 0, out, out + 4);
      if (result !== 0) return null;
      const ptr = this.g.view().getUint32(out, true);
      const len = this.g.view().getUint32(out + 4, true);
      const bytes = this.g.u8().slice(ptr, ptr + len);
      if (ptr) this.g.x.ghostty_free!(0, ptr, len);
      return bytes;
    } finally {
      this.g.free(out, 8);
    }
  }

  encodeSnapshot(): Uint8Array {
    const out = this.g.alloc(8);
    try {
      this.g.check("snapshot_encode_alloc", this.g.x.ghostty_snapshot_encode_alloc!(this.handle, 0, out, out + 4));
      const ptr = this.g.view().getUint32(out, true);
      const len = this.g.view().getUint32(out + 4, true);
      const bytes = this.g.u8().slice(ptr, ptr + len);
      this.g.x.ghostty_free!(0, ptr, len);
      return bytes;
    } finally {
      this.g.free(out, 8);
    }
  }

  format(options: FormatOptions = {}): Buffer {
    const emit = options.emit ?? "plain";
    const key = JSON.stringify(options);
    if (!this.formatter || key !== this.formatterKey) {
      if (this.formatter) this.g.x.ghostty_formatter_free!(this.formatter);
      this.g.check("formatter_terminal_new", this.g.x.ghostty_formatter_terminal_new!(0, this.g.slotPtr, this.handle));
      this.formatter = this.g.takeOpaque();
      this.formatterKey = key;
      const value = this.g.alloc(4);
      const set = (name: string, write: (v: DataView) => void): void => {
        write(this.g.view());
        const option = this.g.enumValue("GhosttyFormatterOption", name);
        this.g.check(`formatter_set ${name}`, this.g.x.ghostty_formatter_set!(this.formatter, option, value));
      };
      set("EMIT", (v) => v.setInt32(value, this.g.enumValue("GhosttyFormatterFormat", emit.toUpperCase()), true));
      if (options.trim !== undefined) set("TRIM", (v) => v.setUint8(value, options.trim ? 1 : 0));
      if (options.unwrap !== undefined) set("UNWRAP", (v) => v.setUint8(value, options.unwrap ? 1 : 0));
      if (options.extras !== undefined) set("EXTRAS", (v) => v.setUint32(value, options.extras!, true));
      this.g.free(value, 4);
    }
    const out = this.g.alloc(8);
    try {
      this.g.check("formatter_format_alloc", this.g.x.ghostty_formatter_format_alloc!(this.formatter, 0, out, out + 4));
      const ptr = this.g.view().getUint32(out, true);
      const len = this.g.view().getUint32(out + 4, true);
      const bytes = Buffer.from(this.g.u8().subarray(ptr, ptr + len));
      if (ptr) this.g.x.ghostty_free!(0, ptr, len);
      return bytes;
    } finally {
      this.g.free(out, 8);
    }
  }

  free(): void {
    if (this.formatter) this.g.x.ghostty_formatter_free!(this.formatter);
    this.formatter = 0;
    this.g.x.ghostty_terminal_free!(this.handle);
  }
}
