import { num, type Keys } from "./picture-commands";

/** The longest side Ghostty takes. */
const SIDE_MAX = 10_000;
const PNG = 100;
const PNG_SIGNATURE = 0x89504e47;
const PNG_HEADER_LENGTH = 24;

type Bytes = Uint8Array<ArrayBuffer>;

export interface Pixels {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  /** What Ghostty counts for it: 3 bytes a pixel for RGB, 4 for RGBA and for a PNG. */
  bytes: number;
}

export function bytesOfBase64(text: string): Bytes | null {
  let binary: string;
  try {
    binary = atob(text);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

/** The picture a program sent; null for one that is broken, or over `maxBytes`, which is known before it is decoded. */
export async function readPixels(keys: Keys, parts: Bytes[], maxBytes: number): Promise<Pixels | null> {
  try {
    const sent = new Blob(parts);
    const data = keys.has("o") ? await inflate(sent, maxBytes) : sent;
    const format = num(keys, "f") || 32;
    let [width, height] = [num(keys, "s"), num(keys, "v")];
    if (format === PNG) {
      const header = new DataView(await data.slice(0, PNG_HEADER_LENGTH).arrayBuffer());
      if (header.getUint32(0) !== PNG_SIGNATURE) return null;
      [width, height] = [header.getUint32(16), header.getUint32(20)];
    } else if (format !== 24 && format !== 32) return null;
    const bytes = width * height * (format === 24 ? 3 : 4);
    if (bytes === 0 || bytes > maxBytes || width > SIDE_MAX || height > SIDE_MAX) return null;
    if (format !== PNG && data.size !== bytes) return null;
    const source = format === PNG ? data : new ImageData(rgbaOf(await data.arrayBuffer(), format), width, height);
    return { bitmap: await createImageBitmap(source), width, height, bytes };
  } catch {
    return null;
  }
}

function rgbaOf(data: ArrayBuffer, format: number): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(data);
  if (format === 32) return pixels;
  const rgba = new Uint8ClampedArray((pixels.length / 3) * 4);
  for (let at = 0; at < rgba.length; at += 1) rgba[at] = at % 4 === 3 ? 255 : (pixels[at - (at >> 2)] ?? 0);
  return rgba;
}

/** Unpacks zlib data. A few bytes can unpack to gigabytes, so it stops once over `maxBytes`, with nothing. */
async function inflate(data: Blob, maxBytes: number): Promise<Blob> {
  const reader = data.stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const parts: Bytes[] = [];
  let length = 0;
  while (length <= maxBytes) {
    const { done, value } = await reader.read();
    if (done) return new Blob(parts);
    parts.push(value);
    length += value.length;
  }
  void reader.cancel();
  return new Blob();
}
