import { describe, expect, it } from "vitest";
import { encodeRex1, MAX_OPEN_SEQUENCE_BYTES, Rex1Splitter, type StreamItem } from "./rex1.js";

const NONCE = 18446744073709551000n;

function run(chunks: Buffer[], nonce = NONCE): { bytes: string; messages: unknown[]; held: number } {
  const splitter = new Rex1Splitter(nonce);
  const items: StreamItem[] = chunks.flatMap((chunk) => splitter.push(chunk));
  const bytes = Buffer.concat(items.flatMap((i) => (i.kind === "bytes" ? [i.data] : []))).toString("latin1");
  const messages = items.flatMap((i) => (i.kind === "message" ? [i.message] : []));
  return { bytes, messages, held: splitter.heldBytes() };
}

const resize = { type: "resize", cols: 80, rows: 24, owner: null };
const theme = { type: "theme", foreground: "ffffff", scheme: "dark" };

describe("Rex1Splitter", () => {
  const sample = Buffer.concat([
    Buffer.from("hello \x1b[31mred\x1b[0m\r\n"),
    encodeRex1(NONCE, resize),
    Buffer.from("between \x1b_x\x1b\\ "),
    encodeRex1(NONCE, theme),
    Buffer.from("tailé"),
    encodeRex1(NONCE, { type: "child_exited", exit_code: 3 }),
    Buffer.from("end"),
  ]);
  const expectedBytes = "hello \x1b[31mred\x1b[0m\r\nbetween \x1b_x\x1b\\ tailéend";

  it("splits a stream in one chunk", () => {
    const result = run([sample]);
    expect(result.bytes).toBe(Buffer.from(expectedBytes, "utf8").toString("latin1"));
    expect(result.messages).toMatchObject([
      { type: "resize", cols: 80, rows: 24 },
      { type: "theme", foreground: "ffffff" },
      { type: "child_exited", exit_code: 3 },
    ]);
    expect(result.held).toBe(0);
  });

  it("gives the same result at every chunk boundary, and byte by byte", () => {
    const whole = run([sample]);
    for (let cut = 1; cut < sample.length; cut += 1) {
      const split = run([sample.subarray(0, cut), sample.subarray(cut)]);
      expect(split.bytes).toBe(whole.bytes);
      expect(split.messages).toEqual(whole.messages);
    }
    const singles = run([...sample].map((b) => Buffer.from([b])));
    expect(singles.bytes).toBe(whole.bytes);
    expect(singles.messages).toEqual(whole.messages);
  });

  it("keeps a message with the wrong nonce in the program bytes", () => {
    const fake = encodeRex1(NONCE + 1n, resize);
    const result = run([Buffer.concat([Buffer.from("a"), fake, Buffer.from("b")])]);
    expect(result.messages).toEqual([]);
    expect(Buffer.from(result.bytes, "latin1").equals(Buffer.concat([Buffer.from("a"), fake, Buffer.from("b")]))).toBe(
      true,
    );
  });

  it("skips unknown types and bad JSON", () => {
    const result = run([
      Buffer.concat([
        encodeRex1(NONCE, { type: "mystery", x: 1 }),
        Buffer.from(`\x1b_rex1;${NONCE};{not json\x1b\\`),
        encodeRex1(NONCE, { type: "resize", cols: 0, rows: 5 }),
        Buffer.from("ok"),
      ]),
    ]);
    expect(result.messages).toEqual([]);
    expect(result.bytes).toBe("ok");
  });

  it("releases an opened sequence with no terminator after 64 KiB as program bytes", () => {
    const splitter = new Rex1Splitter(NONCE);
    const items = [...splitter.push(Buffer.from("\x1b_rex1;1;"))];
    expect(items).toEqual([]);
    expect(splitter.heldBytes()).toBe(9);
    const filler = Buffer.alloc(MAX_OPEN_SEQUENCE_BYTES, 0x61);
    items.push(...splitter.push(filler));
    expect(splitter.heldBytes()).toBe(0);
    items.push(...splitter.push(Buffer.from("more")));
    const bytes = Buffer.concat(items.flatMap((i) => (i.kind === "bytes" ? [i.data] : [])));
    expect(bytes.length).toBe(9 + MAX_OPEN_SEQUENCE_BYTES + 4);
    expect(bytes.subarray(0, 9).toString()).toBe("\x1b_rex1;1;");
  });

  it("holds a lone ESC at the end of a chunk until the next one decides", () => {
    const splitter = new Rex1Splitter(NONCE);
    expect(splitter.push(Buffer.from("a\x1b"))).toEqual([{ kind: "bytes", data: Buffer.from("a") }]);
    expect(splitter.heldBytes()).toBe(1);
    expect(splitter.push(Buffer.from("[0m"))).toEqual([{ kind: "bytes", data: Buffer.from("\x1b[0m") }]);
  });
});
