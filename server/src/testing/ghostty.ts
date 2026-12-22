import { Ghostty, NO_LIMIT, type GhosttyModule, type GhosttyTerminal } from "../domain/mirror/ghostty/binding.js";
import { PictureStore, type Placement } from "../domain/mirror/ghostty/picture-store.js";
import { loadVendoredGhostty } from "../domain/mirror/ghostty/vendored.js";

let loaded: GhosttyModule | null = null;
let instance: Ghostty | null = null;

/** The vendored ghostty-vt.wasm, checked and compiled once per test file. */
export function testGhostty(): GhosttyModule {
  loaded ??= loadVendoredGhostty();
  return loaded;
}

function scratch(): Ghostty {
  instance ??= new Ghostty(testGhostty().module);
  return instance;
}

/**
 * A terminal of its own in a scratch instance, with no history limit, cells of 8x16 pixels, and room for pictures,
 * holding `bytes`. Free it when done.
 */
export function terminalOf(bytes: string | Uint8Array, cols = 80, rows = 24): GhosttyTerminal {
  const terminal = scratch().newTerminal(cols, rows);
  terminal.setSize("SCROLLBACK_MAX_BYTES", NO_LIMIT);
  terminal.setSize("CONTINUATION_MAX_BYTES", 1 << 20);
  terminal.setPictureBytes(64 << 20);
  terminal.resize(cols, rows, { width: 8, height: 16 });
  terminal.write(typeof bytes === "string" ? Buffer.from(bytes, "utf8") : bytes);
  return terminal;
}

/** What Rex sends first on a stream: a GHOSTSNP snapshot of a terminal that was written `bytes`. */
export function snapshotOf(bytes: string | Uint8Array, cols = 80, rows = 24): Buffer {
  const terminal = terminalOf(bytes, cols, rows);
  try {
    return terminal.encodeSnapshot();
  } finally {
    terminal.free();
  }
}

/** Every row of a terminal, history first, with trailing blanks and blank rows at the end taken off. */
export function rowsOf(terminal: GhosttyTerminal): string[] {
  const rows = terminal
    .formatPlain()
    .split("\n")
    .map((row) => row.trimEnd());
  while (rows.at(-1) === "") rows.pop();
  return rows;
}

/** The rows a fresh terminal of this size draws from VT, such as a viewer is sent. */
export function rowsDrawnBy(vt: string | Uint8Array, cols: number, rows: number): string[] {
  const terminal = terminalOf(vt, cols, rows);
  try {
    return rowsOf(terminal);
  } finally {
    terminal.free();
  }
}

export interface ShownPicture extends Placement {
  width: number;
  height: number;
  pixels: Buffer;
}

/** Every place the active screen and its history show a picture in, top to bottom, each with the picture's pixels. */
export function picturesOf(terminal: GhosttyTerminal): ShownPicture[] {
  const store = new PictureStore(terminal);
  return store
    .placements()
    .map((placement) => {
      const picture = store.read(placement.imageId);
      if (!picture) throw new Error(`picture ${placement.imageId} has no pixels`);
      return { ...placement, width: picture.width, height: picture.height, pixels: Buffer.from(picture.pixels) };
    })
    .sort((a, b) => (a.at?.row ?? -1) - (b.at?.row ?? -1) || a.imageId - b.imageId || a.placementId - b.placementId);
}
