// Candidate 4: xterm.js 6 kept for text, the pictures drawn in a layer of our own above it. A small parser takes
// Kitty graphics commands (APC G) out of the bytes before xterm.js sees them, keeps the images sent as bytes (t=d,
// chunked or not; PNG, RGB or RGBA), and for a=T and a=p draws the picture as an xterm.js decoration at the cursor,
// then moves the cursor past it as Ghostty does (down rows-1 lines, scrolling, and right cols columns). Pictures
// sent as a path and Unicode placeholders (U=1) are not drawn. See README.md beside it.
import "@xterm/xterm/css/xterm.css";
import { Terminal } from "@xterm/xterm";
import { run } from "./harness.mjs";

const ESC = 0x1b;

function parseKeys(text) {
  const keys = {};
  for (const pair of text.split(",")) {
    const at = pair.indexOf("=");
    if (at > 0) keys[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return keys;
}

function base64Bytes(text) {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function decode(image) {
  const { keys, data } = image;
  const format = Number(keys.f ?? 32);
  if (format === 100) return createImageBitmap(new Blob([data], { type: "image/png" }));
  const width = Number(keys.s);
  const height = Number(keys.v);
  const rgba = new Uint8ClampedArray(width * height * 4);
  if (format === 32) rgba.set(data.subarray(0, rgba.length));
  else for (let i = 0, j = 0; j < rgba.length; i += 3, j += 4) rgba.set([data[i], data[i + 1], data[i + 2], 255], j);
  return createImageBitmap(new ImageData(rgba, width, height));
}

// Splits the program's bytes into text for xterm.js and Kitty graphics commands, across chunk boundaries.
class ApcSplitter {
  constructor(onText, onCommand) {
    this.onText = onText;
    this.onCommand = onCommand;
    this.held = new Uint8Array(0);
  }

  push(chunk) {
    let bytes = chunk;
    if (this.held.length) {
      bytes = new Uint8Array(this.held.length + chunk.length);
      bytes.set(this.held);
      bytes.set(chunk, this.held.length);
      this.held = new Uint8Array(0);
    }
    let from = 0;
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] !== ESC) continue;
      if (i + 2 >= bytes.length) {
        // Maybe the start of an APC G: hold it for the next chunk.
        if (i + 1 >= bytes.length || bytes[i + 1] === 0x5f) {
          this.onText(bytes.subarray(from, i));
          this.held = bytes.slice(i);
          return;
        }
        continue;
      }
      if (bytes[i + 1] !== 0x5f || bytes[i + 2] !== 0x47) continue;
      let end = -1;
      for (let j = i + 3; j + 1 < bytes.length; j++) {
        if (bytes[j] === ESC && bytes[j + 1] === 0x5c) {
          end = j;
          break;
        }
      }
      if (end < 0) {
        this.onText(bytes.subarray(from, i));
        this.held = bytes.slice(i);
        return;
      }
      this.onText(bytes.subarray(from, i));
      this.onCommand(new TextDecoder().decode(bytes.subarray(i + 3, end)));
      from = end + 2;
      i = end + 1;
    }
    this.onText(bytes.subarray(from));
  }
}

// A picture's size in pixels: s and v for raw pixels, the IHDR chunk for a PNG.
function pixelSize(image) {
  const { keys, data } = image;
  if (Number(keys.f ?? 32) === 100 && data.length >= 24) {
    const view = new DataView(data.buffer, data.byteOffset);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  return { width: Number(keys.s ?? 0), height: Number(keys.v ?? 0) };
}

class PictureLayer {
  constructor(term) {
    this.term = term;
    this.images = new Map();
    this.loading = null;
    this.decorations = [];
  }

  cell() {
    const screen = this.term.element.querySelector(".xterm-screen").getBoundingClientRect();
    return { width: screen.width / this.term.cols, height: screen.height / this.term.rows };
  }

  command(text) {
    const at = text.indexOf(";");
    const keys = parseKeys(at < 0 ? text : text.slice(0, at));
    const payload = at < 0 ? "" : text.slice(at + 1);
    if (this.loading) {
      // A continuation chunk: only m and the payload count.
      this.loading.parts.push(payload);
      if (keys.m !== "1") this.finish(this.loading);
      return;
    }
    const action = keys.a ?? "t";
    if (action === "t" || action === "T") {
      if ((keys.t ?? "d") !== "d") return; // a path: not drawn
      const load = { keys, parts: [payload] };
      if (keys.m === "1") this.loading = load;
      else this.finish(load);
    } else if (action === "p") {
      if (keys.U === "1") return; // Unicode placeholders: not drawn
      this.place(this.images.get(keys.i), keys);
    }
  }

  finish(load) {
    this.loading = null;
    const image = { keys: load.keys, data: base64Bytes(load.parts.join("")) };
    image.bitmap = decode(image);
    if (load.keys.i) this.images.set(load.keys.i, image);
    if ((load.keys.a ?? "t") === "T") this.place(image, load.keys);
  }

  // Draws the picture at the cursor once xterm.js has parsed the bytes before it, then moves the cursor past it.
  // Both are queued now, in order, before any text after the command: xterm.js runs a write's callback before it
  // parses the next write.
  place(image, keys) {
    if (!image) return;
    const term = this.term;
    const cell = this.cell();
    const { width, height } = pixelSize(image);
    const cols = Number(keys.c ?? 0) || Math.ceil(width / cell.width) || 1;
    const rows = Number(keys.r ?? 0) || Math.ceil(height / cell.height) || 1;
    term.write("", () => {
      const marker = term.registerMarker(0);
      const decoration = term.registerDecoration({ marker, x: term.buffer.active.cursorX, width: cols, height: rows });
      decoration?.onRender((element) => {
        if (element.firstChild) return;
        const canvas = document.createElement("canvas");
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        element.append(canvas);
        image.bitmap.then((bitmap) => {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext("2d").drawImage(bitmap, 0, 0);
        });
      });
      if (decoration) this.decorations.push(decoration);
    });
    if (keys.C !== "1") term.write(`${"\n".repeat(rows - 1)}\x1b[${cols}C`);
  }

  clear() {
    for (const decoration of this.decorations) decoration.dispose();
    this.decorations = [];
    this.images.clear();
    this.loading = null;
  }
}

export const adapter = {
  async create(element, cols, rows) {
    const term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 5000, fontSize: 13, fontFamily: "monospace" });
    term.open(element);
    const layer = new PictureLayer(term);
    const splitter = new ApcSplitter(
      (text) => text.length && term.write(text.slice()),
      (command) => layer.command(command),
    );
    const encoder = new TextEncoder();
    return {
      reset() {
        layer.clear();
        term.reset();
      },
      resize: (c, r) => term.resize(c, r),
      write: (data) => splitter.push(typeof data === "string" ? encoder.encode(data) : data),
      rows() {
        const buffer = term.buffer.active;
        const out = [];
        for (let y = 0; y < term.rows; y++) out.push(buffer.getLine(buffer.viewportY + y)?.translateToString(true) ?? "");
        return out;
      },
      screen: () => JSON.parse(JSON.stringify(term.element.querySelector(".xterm-screen").getBoundingClientRect())),
      pictures: () => layer.decorations.filter((decoration) => !decoration.isDisposed).length,
      dispose: () => term.dispose(),
    };
  },
};

run(adapter);
