// The picture the probes send, and the Kitty graphics sequences that send it. Everything is built from a fixed
// seed, so every run sends the same bytes and the probes outside the terminal know what to look for.
import { crc32, deflateSync } from "node:zlib";

export const WIDTH = 64;
export const HEIGHT = 64;
export const IMAGE_ID = 7;
export const COLS = 8;
export const ROWS = 4;
export const CHUNK = 4096;

// The rows the programs print around each way of showing the picture, so a screen's rows can be found again.
export const MARKERS = ["IMG-T", "AFTER-T", "IMG-P", "AFTER-P", "IMG-U", "AFTER-U"];

// RGBA, fully opaque, the colour bytes from a linear congruential generator: deflate can't shrink them much,
// so the picture is about 16 KiB however it is stored.
export function pixels() {
  const out = Buffer.alloc(WIDTH * HEIGHT * 4);
  let seed = 0x19;
  for (let i = 0; i < out.length; i++) {
    if (i % 4 === 3) {
      out[i] = 255;
      continue;
    }
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    out[i] = seed >>> 24;
  }
  return out;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export function png() {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header[8] = 8; // bits per channel
  header[9] = 6; // RGBA
  const rgba = pixels();
  const stride = WIDTH * 4;
  const raw = Buffer.alloc(HEIGHT * (stride + 1));
  for (let y = 0; y < HEIGHT; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const apc = (keys, payload = "") => `\x1b_G${keys}${payload ? `;${payload}` : ""}\x1b\\`;

// Direct transmission and display (a=T) of the PNG (f=100), base64 in chunks of 4,096 bytes with m=1 on all but
// the last; then the same image placed again by its id (a=p); then a virtual placement for Unicode placeholders.
export function sequences() {
  const data = png().toString("base64");
  const parts = [];
  for (let at = 0; at < data.length; at += CHUNK) parts.push(data.slice(at, at + CHUNK));
  const transmit = parts.map((part, i) => {
    const more = i < parts.length - 1 ? 1 : 0;
    const keys = i === 0 ? `a=T,f=100,i=${IMAGE_ID},c=${COLS},r=${ROWS},m=${more}` : `m=${more}`;
    return apc(keys, part);
  });
  return {
    pngBytes: png().length,
    base64Bytes: data.length,
    transmit,
    place: apc(`a=p,i=${IMAGE_ID},p=2,c=${COLS},r=${ROWS}`),
    virtual: apc(`a=p,U=1,i=${IMAGE_ID},p=3,c=${COLS},r=${ROWS}`),
  };
}

// The first diacritics of the protocol's row and column list (rowcolumn-diacritics.txt): index 0 is U+0305.
const DIACRITICS = [0x0305, 0x030d, 0x030e, 0x0310, 0x0312, 0x033d, 0x033e, 0x033f];

// The placeholder rows: U+10EEEE with a row and a column diacritic in each cell, the image id as the foreground
// colour (38;5;7), as a program prints them after a virtual placement.
export function placeholderRows() {
  const rows = [];
  for (let row = 0; row < ROWS; row++) {
    let line = `\x1b[38;5;${IMAGE_ID}m`;
    for (let col = 0; col < COLS; col++) {
      line += String.fromCodePoint(0x10eeee, DIACRITICS[row], DIACRITICS[col]);
    }
    rows.push(`${line}\x1b[39m`);
  }
  return rows;
}
