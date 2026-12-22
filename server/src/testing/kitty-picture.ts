import { crc32, deflateSync } from "node:zlib";

const WIDTH = 64;
const HEIGHT = 64;
const CHUNK = 4096;
export const PICTURE_ROWS = 4;

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** The picture's 64x64 RGBA pixels, whose colours come from a fixed seed, so every run sends the same bytes. */
export function picturePixels(): Buffer {
  const pixels = Buffer.alloc(HEIGHT * WIDTH * 4);
  let seed = 0x19;
  for (let at = 0; at < pixels.length; at += 1) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    pixels[at] = at % 4 === 3 ? 255 : seed >>> 24;
  }
  return pixels;
}

export function picturePng(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header[8] = 8;
  header[9] = 6;
  const pixels = picturePixels();
  const stride = WIDTH * 4;
  const raw = Buffer.alloc(HEIGHT * (stride + 1));
  for (let y = 0; y < HEIGHT; y += 1) pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A Kitty graphics command, its data as base64 in pieces with m=1 on all but the last. */
export function kittyCommand(keys: string, data: Buffer = Buffer.alloc(0), pieceLength = CHUNK): string {
  const base64 = data.toString("base64");
  const pieces: string[] = [];
  for (let at = 0; at < base64.length; at += pieceLength) pieces.push(base64.slice(at, at + pieceLength));
  if (pieces.length < 2) return `\x1b_G${keys};${base64}\x1b\\`;
  return pieces
    .map((piece, i) => {
      const more = i < pieces.length - 1 ? 1 : 0;
      return `\x1b_G${i === 0 ? `${keys},` : ""}m=${more};${piece}\x1b\\`;
    })
    .join("");
}

/**
 * The picture brief 19's probe showed: a=T of the PNG, 8 columns by 4 rows, in pieces. A terminal that draws Kitty
 * pictures leaves the cursor on the picture's last row, in the column after it.
 */
export function kittyPicture(): string {
  return kittyCommand(`a=T,f=100,i=7,c=8,r=${PICTURE_ROWS}`, picturePng());
}
