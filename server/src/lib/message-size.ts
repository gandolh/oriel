export function messageBytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}
