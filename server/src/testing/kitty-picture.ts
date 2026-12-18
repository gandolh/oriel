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

/** A 64x64 RGBA PNG whose colours come from a fixed seed, so every run sends the same bytes. */
function png(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = WIDTH * 4;
  const raw = Buffer.alloc(HEIGHT * (stride + 1));
  let seed = 0x19;
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < stride; x += 1) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      raw[y * (stride + 1) + 1 + x] = x % 4 === 3 ? 255 : seed >>> 24;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * The picture brief 19's probe showed: a=T of the PNG, 8 columns by 4 rows, its base64 in 4,096-byte chunks with
 * m=1 on all but the last. A terminal that draws Kitty pictures moves the cursor past its rows; this build doesn't.
 */
export function kittyPicture(): string {
  const data = png().toString("base64");
  const parts: string[] = [];
  for (let at = 0; at < data.length; at += CHUNK) parts.push(data.slice(at, at + CHUNK));
  return parts
    .map((part, i) => {
      const more = i < parts.length - 1 ? 1 : 0;
      const keys = i === 0 ? `a=T,f=100,i=7,c=8,r=${PICTURE_ROWS},m=${more}` : `m=${more}`;
      return `\x1b_G${keys};${part}\x1b\\`;
    })
    .join("");
}
