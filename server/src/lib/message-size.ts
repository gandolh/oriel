/** The size a text message has on the wire, in bytes. */
export function messageBytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}
