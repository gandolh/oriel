// Candidate 3: a renderer of our own over libghostty's render state, in the wasm build-wasm.sh makes (Kitty graphics
// on). A canvas: each frame updates the render state, paints the cells' backgrounds, the pictures, then the text.
// Just enough to show a block: no cursor, selection, input or styles beyond colours. See README.md beside it.
import { run } from "./harness.mjs";

const FONT_PX = 13;
const PLACEHOLDER = 0x10eeee;
let compiled = null;

class Binding {
  constructor(instance) {
    this.x = instance.exports;
    this.memory = instance.exports.memory;
    this.types = JSON.parse(this.cstring(this.x.ghostty_type_json())).types;
    this.slot = this.x.ghostty_wasm_alloc_opaque();
    this.cell = this.alloc(16);
    this.scratch = 0;
    this.scratchLen = 0;
  }
  view() {
    return new DataView(this.memory.buffer);
  }
  u8() {
    return new Uint8Array(this.memory.buffer);
  }
  cstring(ptr) {
    const bytes = this.u8();
    let end = ptr;
    while (bytes[end] !== 0) end++;
    return new TextDecoder().decode(bytes.subarray(ptr, end));
  }
  e(type, name) {
    const value = this.types[type]?.values?.[name];
    if (value === undefined) throw new Error(`no ${type}.${name}`);
    return value;
  }
  check(call, result) {
    if (result !== 0) throw new Error(`${call} returned ${result}`);
  }
  alloc(len) {
    return this.x.ghostty_wasm_alloc(len);
  }
  take() {
    return this.x.ghostty_wasm_take_opaque(this.slot);
  }
  writeBytes(bytes) {
    if (bytes.length > this.scratchLen) {
      if (this.scratch) this.x.ghostty_wasm_free(this.scratch, this.scratchLen);
      this.scratchLen = Math.max(bytes.length, 65536);
      this.scratch = this.alloc(this.scratchLen);
    }
    this.u8().set(bytes, this.scratch);
    return this.scratch;
  }
}

async function binding() {
  compiled ??= WebAssembly.compileStreaming(fetch("/__spike29/ghostty-vt.wasm"));
  return new Binding(await WebAssembly.instantiate(await compiled, {}));
}

export const adapter = {
  async create(element, cols, rows) {
    const g = await binding();
    const x = g.x;
    const canvas = document.createElement("canvas");
    element.append(canvas);
    const ctx = canvas.getContext("2d");
    ctx.font = `${FONT_PX}px monospace`;
    const cellW = Math.ceil(ctx.measureText("M").width);
    const cellH = Math.ceil(FONT_PX * 1.25);

    g.check("terminal_new", x.ghostty_terminal_new(0, g.slot, cols, rows));
    const term = g.take();
    g.check("render_state_new", x.ghostty_render_state_new(0, g.slot));
    const state = g.take();
    g.check("row_iterator_new", x.ghostty_render_state_row_iterator_new(0, g.slot));
    const rowIterator = g.take();
    g.check("row_cells_new", x.ghostty_render_state_row_cells_new(0, g.slot));
    const cells = g.take();
    g.check("image_iterator_new", x.ghostty_render_state_image_iterator_new(0, g.slot));
    const images = g.take();
    const utf8 = g.alloc(64);
    const buffer = g.alloc(12);

    let size = { cols, rows };
    const bitmaps = new Map();
    let drawnPictures = 0;
    let scheduled = 0;
    let lastRows = [];

    function resize(c, r) {
      size = { cols: c, rows: r };
      g.check("terminal_resize", x.ghostty_terminal_resize(term, c, r, cellW, cellH));
      canvas.width = c * cellW;
      canvas.height = r * cellH;
      schedule();
    }

    function rgb(kind, cellsHandle) {
      const result = x.ghostty_render_state_row_cells_get(cellsHandle, g.e("GhosttyRenderStateRowCellsData", kind), g.cell);
      if (result !== 0) return null;
      const v = g.view();
      return `rgb(${v.getUint8(g.cell)},${v.getUint8(g.cell + 1)},${v.getUint8(g.cell + 2)})`;
    }

    function text(cellsHandle) {
      const v = g.view();
      v.setUint32(buffer, utf8, true);
      v.setUint32(buffer + 4, 64, true);
      v.setUint32(buffer + 8, 0, true);
      const result = x.ghostty_render_state_row_cells_get(cellsHandle, g.e("GhosttyRenderStateRowCellsData", "GRAPHEMES_UTF8"), buffer);
      if (result !== 0) return "";
      const len = g.view().getUint32(buffer + 8, true);
      return new TextDecoder().decode(g.u8().subarray(utf8, utf8 + len));
    }

    function picture(id) {
      g.check("terminal_get KITTY_GRAPHICS", x.ghostty_terminal_get(term, g.e("GhosttyTerminalData", "KITTY_GRAPHICS"), g.cell));
      const image = x.ghostty_kitty_graphics_image(g.view().getUint32(g.cell, true), id);
      if (!image) return null;
      const read = (name) => {
        g.check(`image_get ${name}`, x.ghostty_kitty_graphics_image_get(image, g.e("GhosttyKittyGraphicsImageData", name), g.cell));
        return g.view().getUint32(g.cell, true);
      };
      const width = read("WIDTH");
      const height = read("HEIGHT");
      const generation = read("GENERATION");
      const key = `${id}:${generation}`;
      if (!bitmaps.has(key)) {
        g.check("image_get PIXELS", x.ghostty_kitty_graphics_image_get(image, g.e("GhosttyKittyGraphicsImageData", "PIXELS"), g.cell));
        const ptr = g.view().getUint32(g.cell, true);
        const len = g.view().getUint32(g.cell + 4, true);
        const pixels = new Uint8ClampedArray(g.u8().slice(ptr, ptr + len));
        const entry = { bitmap: null };
        bitmaps.set(key, entry);
        createImageBitmap(new ImageData(pixels, width, height)).then((bitmap) => {
          entry.bitmap = bitmap;
          schedule();
        });
      }
      return bitmaps.get(key).bitmap;
    }

    function draw() {
      scheduled = 0;
      g.check("render_state_update", x.ghostty_render_state_update(state, term));
      ctx.fillStyle = "#1e1e1e";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      // Backgrounds and text, row by row; the text is kept to paint after the pictures.
      const glyphs = [];
      const rowsText = [];
      g.view().setUint32(g.cell, rowIterator, true);
      g.check("render_state_get ROW_ITERATOR", x.ghostty_render_state_get(state, g.e("GhosttyRenderStateData", "ROW_ITERATOR"), g.cell));
      let y = 0;
      while (x.ghostty_render_state_row_iterator_next(rowIterator)) {
        g.view().setUint32(g.cell, cells, true);
        g.check("row_get CELLS", x.ghostty_render_state_row_get(rowIterator, g.e("GhosttyRenderStateRowData", "CELLS"), g.cell));
        let col = 0;
        let line = "";
        while (x.ghostty_render_state_row_cells_next(cells)) {
          const bg = rgb("BG_COLOR", cells);
          if (bg) {
            ctx.fillStyle = bg;
            ctx.fillRect(col * cellW, y * cellH, cellW, cellH);
          }
          const t = text(cells);
          if (t && t.codePointAt(0) !== PLACEHOLDER) {
            glyphs.push([t, col, y, rgb("FG_COLOR", cells) ?? "#dddddd"]);
            line += t;
          } else line += t ? "" : " ";
          col++;
        }
        rowsText.push(line.trimEnd());
        y++;
      }
      // Pictures between the backgrounds and the text, as most programs place them.
      let count = 0;
      g.view().setUint32(g.cell, images, true);
      g.check("render_state_get IMAGE_ITERATOR", x.ghostty_render_state_get(state, g.e("GhosttyRenderStateData", "IMAGE_ITERATOR"), g.cell));
      while (x.ghostty_render_state_image_iterator_next(images)) {
        const get = (name) => {
          g.view().setBigUint64(g.cell, 0n, true);
          g.check(`image_get ${name}`, x.ghostty_render_state_image_get(images, g.e("GhosttyRenderStateImageData", name), g.cell));
          return g.view().getInt32(g.cell, true);
        };
        const bitmap = picture(get("IMAGE_ID"));
        count++;
        if (!bitmap) continue;
        ctx.drawImage(
          bitmap,
          get("SOURCE_X"),
          get("SOURCE_Y"),
          get("SOURCE_WIDTH"),
          get("SOURCE_HEIGHT"),
          get("VIEWPORT_COL") * cellW + get("CELL_OFFSET_X"),
          get("VIEWPORT_ROW") * cellH + get("CELL_OFFSET_Y"),
          get("PIXEL_WIDTH"),
          get("PIXEL_HEIGHT"),
        );
      }
      drawnPictures = count;
      ctx.textBaseline = "top";
      for (const [t, col, row, fg] of glyphs) {
        ctx.fillStyle = fg;
        ctx.fillText(t, col * cellW, row * cellH + 1);
      }
      lastRows = rowsText;
    }

    function schedule() {
      scheduled ||= requestAnimationFrame(draw);
    }

    const encoder = new TextEncoder();
    resize(cols, rows);
    return {
      reset() {
        const bytes = encoder.encode("\x1bc");
        x.ghostty_terminal_vt_write(term, g.writeBytes(bytes), bytes.length);
        schedule();
      },
      resize,
      write(data) {
        const bytes = typeof data === "string" ? encoder.encode(data) : data;
        x.ghostty_terminal_vt_write(term, g.writeBytes(bytes), bytes.length);
        schedule();
      },
      rows: () => (scheduled ? (draw(), lastRows) : lastRows).slice(0, size.rows),
      screen: () => JSON.parse(JSON.stringify(canvas.getBoundingClientRect())),
      pictures: () => drawnPictures,
      dispose() {
        cancelAnimationFrame(scheduled);
        x.ghostty_render_state_image_iterator_free(images);
        x.ghostty_render_state_row_cells_free(cells);
        x.ghostty_render_state_row_iterator_free(rowIterator);
        x.ghostty_render_state_free(state);
        x.ghostty_terminal_free(term);
        canvas.remove();
      },
    };
  },
};

run(adapter);
