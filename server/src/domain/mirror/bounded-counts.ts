import type { IDisposable, IFunctionIdentifier, Terminal } from "@xterm/headless";

const REPEAT_LIMIT = 65_536;

const ROW_COUNTS = ["S", "T", "L", "M"];
const COLUMN_COUNTS = ["I", "Z"];

interface LiveParams {
  readonly params: Int32Array;
}

interface ParserHooks {
  registerCsiHandler(id: IFunctionIdentifier, callback: (params: LiveParams) => boolean): IDisposable;
}

export function boundCounts(term: Terminal, onRefused: () => void): void {
  const core = (term as unknown as { _core?: Partial<ParserHooks> })._core;
  if (typeof core?.registerCsiHandler !== "function") throw new Error("this xterm has no parser hook to bound counts");
  const hooks = core as ParserHooks;
  for (const final of ROW_COUNTS) hooks.registerCsiHandler({ final }, (params) => clamp(params, term.rows));
  for (const final of COLUMN_COUNTS) hooks.registerCsiHandler({ final }, (params) => clamp(params, term.cols));
  hooks.registerCsiHandler({ final: "b" }, (params) => {
    if (repeatFits(term, params.params[0] ?? 0)) return false;
    void Promise.resolve()
      .then(onRefused)
      .catch(() => undefined);
    return true;
  });
}

function clamp(params: LiveParams, limit: number): boolean {
  if ((params.params[0] ?? 0) > limit) params.params[0] = limit;
  return false;
}

function repeatFits(term: Terminal, count: number): boolean {
  try {
    const buffer = term.buffer.active;
    const line = buffer.getLine(buffer.baseY + buffer.cursorY);
    let units = 1;
    for (const x of [buffer.cursorX - 1, buffer.cursorX - 2]) {
      if (x >= 0) units = Math.max(units, line?.getCell(x)?.getChars().length ?? 0);
    }
    return Math.max(count, 1) * units <= Math.min(term.cols * term.rows, REPEAT_LIMIT);
  } catch {
    return false;
  }
}
