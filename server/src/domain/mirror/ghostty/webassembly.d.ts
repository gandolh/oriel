// The parts of the WebAssembly JavaScript API the binding uses. TypeScript declares them only in its DOM and worker
// libraries, which the server doesn't load, and Node's own types don't declare them.
declare namespace WebAssembly {
  type ExportValue = ((...args: number[]) => number) | Memory | Table | Global;
  type Exports = Record<string, ExportValue>;
  type Imports = Record<string, Record<string, unknown>>;

  class Module {
    constructor(bytes: Uint8Array);
  }

  class Instance {
    constructor(module: Module, imports?: Imports);
    readonly exports: Exports;
  }

  class Memory {
    private constructor();
    readonly buffer: ArrayBuffer;
  }

  class Table {
    private constructor();
  }

  class Global {
    private constructor();
  }

  /** A trap: the instance hit unreachable code, an access out of bounds, or a stack overflow. */
  class RuntimeError extends Error {}
}
