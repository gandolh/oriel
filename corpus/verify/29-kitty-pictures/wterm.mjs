// Candidate 1: wterm's DOM terminal with @wterm/ghostty, its libghostty core built from Ghostty v1.3.1 with
// wterm's own patches and graphics API. The core's wasm is served beside the bundle. See README.md beside it.
import "@wterm/dom/css";
import { WTerm } from "@wterm/dom";
import { GhosttyCore } from "@wterm/ghostty";
import { run } from "./harness.mjs";

export const adapter = {
  async create(element, cols, rows) {
    const core = await GhosttyCore.load({ wasmPath: "/__spike29/wterm-ghostty-vt.wasm", scrollbackLines: 5000 });
    const term = new WTerm(element, { core, cols, rows, autoResize: false, renderer: "dom" });
    await term.init();
    return {
      reset: () => term.write("\x1bc"),
      resize(c, r) {
        term.resize(c, r);
        // wterm fixes its height to the grid only in init() when it doesn't fit itself; Oriel sizes the block.
        term._lockHeight();
      },
      write: (data) => term.write(data),
      rows() {
        const out = [];
        for (let y = 0; y < term.rows; y++) {
          let line = "";
          for (let x = 0; x < term.cols; x++) {
            const cell = core.getCell(y, x);
            if (cell.width === 0) continue;
            line += cell.chars ?? (cell.char > 0 ? String.fromCodePoint(cell.char) : " ");
          }
          out.push(line.trimEnd());
        }
        return out;
      },
      screen: () => JSON.parse(JSON.stringify(element.getBoundingClientRect())),
      pictures: () => core.getGraphicsState?.()?.placements.length ?? 0,
      dispose: () => term.destroy(),
    };
  },
};

run(adapter);
