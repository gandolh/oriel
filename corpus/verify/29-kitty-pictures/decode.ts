// Step 2's check: a ghostty-vt.wasm built with Kitty graphics on decodes brief 19's picture. No Rex: the bytes are
// the ones brief 19's image.mjs writes, from its picture.mjs. The render state's image iterator should list the
// picture's placements, the stored image should be 64x64 with brief 19's exact pixels, the rows after it should land
// where Rex puts them, and a snapshot encoded from this terminal should keep the picture. See README.md beside it.
import { compileGhostty, Ghostty, type Terminal } from "../18-libghostty-mirror/ghostty.ts";
import { COLS, HEIGHT, IMAGE_ID, MARKERS, ROWS, WIDTH, pixels, placeholderRows, sequences } from "../19-terminal-features/picture.mjs";

const [wasmPath] = process.argv.slice(2);
if (!wasmPath) throw new Error("usage: decode.ts <ghostty-vt.wasm built with Kitty graphics>");

const results: boolean[] = [];
function step(name: string, ok: boolean, detail = ""): void {
  results.push(ok);
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `: ${detail}` : ""}`);
}

// The bytes a terminal sees when image.mjs runs in it (the terminal's replies go the other way).
function programBytes(): Buffer {
  const { transmit, place, virtual } = sequences();
  const text = [
    "IMG-T\r\n",
    transmit.join(""),
    "\r\nAFTER-T\r\nIMG-P\r\n",
    place,
    "\r\nAFTER-P\r\nIMG-U\r\n",
    virtual,
    placeholderRows().join("\r\n"),
    "\r\nAFTER-U\r\n",
  ].join("");
  return Buffer.from(text, "utf8");
}

function markerRows(term: Terminal): Record<string, number | null> {
  const rows = term.format({ emit: "plain" }).toString("utf8").split("\n").map((row) => row.trimEnd());
  const top = rows.indexOf("IMG-T");
  return Object.fromEntries(MARKERS.map((m) => [m, top < 0 ? null : rows.indexOf(m, top) - top]));
}

type Placement = Record<string, number>;

// Reads every placement the render state lists, through ghostty_render_state_image_get.
function placements(g: Ghostty, term: Terminal): Placement[] {
  const x = g.x;
  const slot = g.slotPtr;
  g.check("render_state_new", x.ghostty_render_state_new!(0, slot));
  const state = g.takeOpaque();
  g.check("image_iterator_new", x.ghostty_render_state_image_iterator_new!(0, slot));
  const iterator = g.takeOpaque();
  const cell = g.alloc(16);
  try {
    g.check("render_state_update", x.ghostty_render_state_update!(state, term.handle));
    g.view().setUint32(cell, iterator, true);
    const key = g.enumValue("GhosttyRenderStateData", "IMAGE_ITERATOR");
    g.check("render_state_get IMAGE_ITERATOR", x.ghostty_render_state_get!(state, key, cell));
    const found: Placement[] = [];
    const fields = ["IMAGE_ID", "KITTY_KIND", "VIEWPORT_COL", "VIEWPORT_ROW", "GRID_COLS", "GRID_ROWS", "PIXEL_WIDTH", "PIXEL_HEIGHT", "SOURCE_WIDTH", "SOURCE_HEIGHT"];
    while (x.ghostty_render_state_image_iterator_next!(iterator)) {
      const one: Placement = {};
      for (const field of fields) {
        g.view().setBigUint64(cell, 0n, true);
        const result = x.ghostty_render_state_image_get!(iterator, g.enumValue("GhosttyRenderStateImageData", field), cell);
        g.check(`image_get ${field}`, result);
        one[field] = g.view().getInt32(cell, true);
      }
      found.push(one);
    }
    return found;
  } finally {
    g.free(cell, 16);
    x.ghostty_render_state_image_iterator_free!(iterator);
    x.ghostty_render_state_free!(state);
  }
}

// The stored image's size and its pixels, through ghostty_kitty_graphics_image.
function storedImage(g: Ghostty, term: Terminal, id: number): { width: number; height: number; pixels: Buffer } | null {
  const x = g.x;
  const cell = g.alloc(16);
  try {
    g.check("terminal_get KITTY_GRAPHICS", x.ghostty_terminal_get!(term.handle, g.enumValue("GhosttyTerminalData", "KITTY_GRAPHICS"), cell));
    const graphics = g.view().getUint32(cell, true);
    const image = x.ghostty_kitty_graphics_image!(graphics, id);
    if (!image) return null;
    const read = (name: string): number => {
      g.check(`image_get ${name}`, x.ghostty_kitty_graphics_image_get!(image, g.enumValue("GhosttyKittyGraphicsImageData", name), cell));
      return g.view().getUint32(cell, true);
    };
    const width = read("WIDTH");
    const height = read("HEIGHT");
    g.check("image_get PIXELS", x.ghostty_kitty_graphics_image_get!(image, g.enumValue("GhosttyKittyGraphicsImageData", "PIXELS"), cell));
    const ptr = g.view().getUint32(cell, true);
    const len = g.view().getUint32(cell + 4, true);
    return { width, height, pixels: Buffer.from(g.u8().slice(ptr, ptr + len)) };
  } finally {
    g.free(cell, 16);
  }
}

const mod = compileGhostty(wasmPath);
console.log(`wasm: ${mod.bytes} bytes, sha256 ${mod.sha256}`);
const g = new Ghostty(mod);
const info = g.buildInfo();
console.log(`version ${g.version()}, build info ${JSON.stringify(info)}`);
step("the build has Kitty graphics on", info.KITTY_GRAPHICS === true);

// Rex's cells are 8x16 pixels (brief 19): an 8x4-cell placement of a 64x64 picture is 64x64 pixels.
const term = g.newTerminal(80, 24);
term.resize(80, 24, 8, 16);
const bytes = programBytes();
const start = performance.now();
term.write(bytes);
const writeMs = performance.now() - start;
console.log(`wrote ${bytes.length} bytes in ${writeMs.toFixed(2)} ms`);

const rows = markerRows(term);
const rexRows = { "IMG-T": 0, "AFTER-T": 5, "IMG-P": 6, "AFTER-P": 11, "IMG-U": 12, "AFTER-U": 17 };
step("the rows after the picture land where Rex puts them", JSON.stringify(rows) === JSON.stringify(rexRows), JSON.stringify(rows));

const listed = placements(g, term);
for (const p of listed) console.log(`seen  placement ${JSON.stringify(p)}`);
const kinds = g.types.types.GhosttyRenderStateKittyPlacementKind?.values ?? {};
const fixed = listed.filter((p) => p.KITTY_KIND === kinds.FIXED);
const virtual = listed.filter((p) => p.KITTY_KIND === kinds.VIRTUAL);
step(
  "the image iterator lists the two fixed placements (a=T, a=p), 8x4 cells, 64x64 pixels",
  fixed.length === 2 && fixed.every((p) => p.IMAGE_ID === IMAGE_ID && p.GRID_COLS === COLS && p.GRID_ROWS === ROWS && p.PIXEL_WIDTH === 64 && p.PIXEL_HEIGHT === 64),
);
step("the image iterator lists the placeholder rows (U=1) as virtual placements", virtual.length === ROWS, `${virtual.length} virtual`);

const image = storedImage(g, term, IMAGE_ID);
step("one image is stored, 64x64", image !== null && image.width === WIDTH && image.height === HEIGHT, image ? `${image.width}x${image.height}` : "none");
step("its pixels are brief 19's, byte for byte (Wuffs decoded the PNG)", image !== null && image.pixels.equals(pixels()));

// The snapshot path: what a server mirror built with Kitty graphics on could hand a viewer that joins later.
const snapshot = term.encodeSnapshot();
const decoded = g.decodeSnapshot(snapshot, { kittyImageStorageLimit: 10_000_000n });
console.log(`seen  snapshot ${snapshot.length} bytes, decoded in ${decoded.ms.toFixed(2)} ms`);
const again = storedImage(g, decoded.term, IMAGE_ID);
step("a snapshot of this terminal keeps the picture", again !== null && again.pixels.equals(pixels()));
step("and its placements", placements(g, decoded.term).length === listed.length, `${placements(g, decoded.term).length} of ${listed.length}`);
decoded.term.free();
term.free();

// Step 4's sizes on the server's side: a picture of 1 MiB and of 5 MiB of base64 (raw RGBA, f=32, sent in 4,096-byte
// chunks as big.mjs sends it) written into a terminal with Kitty graphics on, then a snapshot of it encoded and
// decoded, as a mirror that kept pictures would do for a viewer that joins later.
for (const [mib, width, height] of [
  [1, 512, 384],
  [5, 1024, 960],
] as const) {
  const big = g.newTerminal(80, 24);
  big.resize(80, 24, 8, 16);
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 2654435761) >>> 24;
  const data = rgba.toString("base64");
  let bytes = "IMG-BIG\r\n";
  for (let at = 0; at < data.length; at += 4096) {
    const more = at + 4096 < data.length ? 1 : 0;
    const keys = at === 0 ? `a=T,f=32,s=${width},v=${height},i=29,c=16,r=6,m=${more}` : `m=${more}`;
    bytes += `\x1b_G${keys};${data.slice(at, at + 4096)}\x1b\\`;
  }
  bytes += "\r\nAFTER-BIG\r\n";
  let start = performance.now();
  big.write(Buffer.from(bytes, "latin1"));
  const writeMs = performance.now() - start;
  start = performance.now();
  const encoded = big.encodeSnapshot();
  const encodeMs = performance.now() - start;
  const back = g.decodeSnapshot(encoded, { kittyImageStorageLimit: 10_000_000n });
  const kept = storedImage(g, back.term, 29);
  console.log(
    `seen  ${mib} MiB of base64 (${data.length} bytes, ${width}x${height}): written in ${writeMs.toFixed(1)} ms; snapshot ${encoded.length} bytes, encoded in ${encodeMs.toFixed(1)} ms, decoded in ${back.ms.toFixed(1)} ms; wasm memory ${g.memoryBytes()} bytes`,
  );
  step(`a snapshot keeps the ${mib} MiB picture`, kept !== null && kept.pixels.equals(rgba));
  back.term.free();
  big.free();
}

console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
