import { z } from "zod";

type WasmFunction = (...args: number[]) => number;

// Each export the binding calls, with the argument count its C signature gives it; checked when an instance is made,
// so a changed C API fails at start rather than in the middle of a stream.
const ARITY = {
  ghostty_version: 0,
  ghostty_type_json: 0,
} as const;

type ExportName = keyof typeof ARITY;
type Exports = Record<ExportName, WasmFunction>;

const typeJsonSchema = z.object({
  library_version: z.string(),
  commit: z.string(),
  abi: z.object({ pointer_size: z.number(), usize_size: z.number() }),
});

/** A compiled ghostty-vt.wasm whose file, version and commit were checked against the vendored manifest. */
export interface GhosttyModule {
  readonly module: WebAssembly.Module;
  readonly version: string;
  readonly commit: string;
}

/** One WebAssembly instance of libghostty-vt. Every terminal it makes shares its linear memory. */
export class Ghostty {
  private readonly x: Exports;
  private readonly memory: WebAssembly.Memory;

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
  typeJson(): z.infer<typeof typeJsonSchema> {
    const types = typeJsonSchema.parse(JSON.parse(this.cstring(this.x.ghostty_type_json())));
    if (types.abi.pointer_size !== 4 || types.abi.usize_size !== 4) throw new Error("ghostty-vt.wasm is not wasm32");
    return types;
  }

  private cstring(ptr: number): string {
    const bytes = new Uint8Array(this.memory.buffer);
    const end = bytes.indexOf(0, ptr);
    return new TextDecoder().decode(bytes.subarray(ptr, end < 0 ? ptr : end));
  }
}
