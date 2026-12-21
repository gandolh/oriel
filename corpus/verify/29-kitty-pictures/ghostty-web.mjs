// Candidate 2: ghostty-web, coder's xterm.js-compatible terminal over its own build of Ghostty's wasm (inlined in
// its JavaScript). See README.md beside it.
import { init, Terminal } from "ghostty-web";
import { run } from "./harness.mjs";

let ready = null;

export const adapter = {
  async create(element, cols, rows) {
    ready ??= init();
    await ready;
    const term = new Terminal({ cols, rows, scrollback: 5000, fontSize: 13, fontFamily: "monospace" });
    term.open(element);
    return {
      reset: () => term.reset(),
      resize: (c, r) => term.resize(c, r),
      write: (data) => term.write(data),
      rows() {
        // ghostty-web counts viewportY up from the bottom, and getLine from the top of the history.
        const buffer = term.buffer.active;
        const top = buffer.length - term.rows - buffer.viewportY;
        const out = [];
        for (let y = 0; y < term.rows; y++) out.push(buffer.getLine(top + y)?.translateToString(true) ?? "");
        return out;
      },
      screen: () => JSON.parse(JSON.stringify(element.getBoundingClientRect())),
      pictures: () => 0,
      dispose: () => term.dispose(),
    };
  },
};

run(adapter);
