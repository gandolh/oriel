import { describe, expect, it } from "vitest";
import { encodeRex1 } from "../testing/rex-wire.js";
import { MAX_OPEN_SEQUENCE_BYTES, Rex1Splitter, type StreamItem } from "./rex1.js";

const NONCE = 18446744073709551000n;
const SENTINEL = "\x1bX";

interface Trace {
  bytes: string;
  log: string[];
}

function trace(items: StreamItem[], into: Trace = { bytes: "", log: [] }): Trace {
  for (const item of items) {
    if (item.kind === "bytes") into.bytes += item.data.toString("latin1");
    else into.log.push(`@${into.bytes.length} ${JSON.stringify(item.message)}`);
  }
  return into;
}

function bytesOf(items: StreamItem[]): string {
  return trace(items).bytes;
}

function run(chunks: Buffer[], nonce = NONCE): { bytes: string; messages: unknown[]; held: number } {
  const splitter = new Rex1Splitter(nonce);
  const items: StreamItem[] = chunks.flatMap((chunk) => splitter.push(chunk));
  const bytes = Buffer.concat(items.flatMap((i) => (i.kind === "bytes" ? [i.data] : []))).toString("latin1");
  const messages = items.flatMap((i) => (i.kind === "message" ? [i.message] : []));
  return { bytes, messages, held: splitter.heldBytes() };
}

function splitAll(input: Buffer, sizes: number[], nonce = NONCE): Trace {
  const splitter = new Rex1Splitter(nonce);
  const out: Trace = { bytes: "", log: [] };
  let at = 0;
  for (let k = 0; at < input.length; k += 1) {
    const size = sizes.length === 0 ? input.length : Math.max(1, sizes[k % sizes.length] ?? 1);
    trace(splitter.push(input.subarray(at, at + size)), out);
    at += size;
  }
  trace(splitter.push(Buffer.from(SENTINEL, "latin1")), out);
  expect(splitter.heldBytes()).toBe(0);
  expect(out.bytes.endsWith(SENTINEL)).toBe(true);
  out.bytes = out.bytes.slice(0, -SENTINEL.length);
  return out;
}

function referenceSplit(input: Buffer, nonce = NONCE): Trace {
  const prefix = Buffer.from(`\x1b_rex1;${nonce.toString()};`, "latin1");
  const out: Trace = { bytes: "", log: [] };
  const plain = (from: number, to: number): void => {
    out.bytes += input.subarray(from, to).toString("latin1");
  };
  let i = 0;
  while (i < input.length) {
    if (input[i] !== 0x1b) {
      const next = input.indexOf(0x1b, i);
      const end = next === -1 ? input.length : next;
      plain(i, end);
      i = end;
      continue;
    }
    let j = i + 1;
    while (j < input.length && j - i < prefix.length && input[j] === prefix[j - i]) j += 1;
    if (j - i < prefix.length) {
      plain(i, j);
      i = j;
      continue;
    }
    const found = input.indexOf(0x1b, j);
    const bodyEnd = found === -1 ? input.length : found;
    if (bodyEnd - j > MAX_OPEN_SEQUENCE_BYTES) {
      plain(i, j + MAX_OPEN_SEQUENCE_BYTES + 1);
      i = j + MAX_OPEN_SEQUENCE_BYTES + 1;
      continue;
    }
    if (bodyEnd + 1 >= input.length) {
      plain(i, input.length);
      break;
    }
    if (input[bodyEnd + 1] === 0x5c) {
      const alone = new Rex1Splitter(nonce).push(input.subarray(i, bodyEnd + 2));
      for (const item of alone) {
        if (item.kind === "message") out.log.push(`@${out.bytes.length} ${JSON.stringify(item.message)}`);
      }
      i = bodyEnd + 2;
    } else {
      plain(i, bodyEnd);
      i = bodyEnd;
    }
  }
  return out;
}

function seeded(seed: number): (below: number) => number {
  let state = seed >>> 0;
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

function agreesWithReference(
  input: Buffer,
  nonce: bigint,
  everyCut: boolean,
  random: (below: number) => number,
): Trace {
  const want = referenceSplit(input, nonce);
  expect(splitAll(input, [], nonce)).toEqual(want);
  expect(splitAll(input, [1], nonce)).toEqual(want);
  const sizes = [0, 0, 0, 0].map(() => 1 + random(40));
  expect(splitAll(input, sizes, nonce)).toEqual(want);
  if (!everyCut) return want;
  for (let cut = 0; cut <= input.length; cut += 1) {
    expect(splitAll(input, [cut, input.length], nonce)).toEqual(want);
  }
  return want;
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

  it("releases an opened message with no terminator after 64 KiB of body as program bytes", () => {
    const opener = `\x1b_rex1;${NONCE};`;
    const splitter = new Rex1Splitter(NONCE);
    const items = [...splitter.push(Buffer.from(opener, "latin1"))];
    expect(items).toEqual([]);
    expect(splitter.heldBytes()).toBe(opener.length);
    items.push(...splitter.push(Buffer.alloc(MAX_OPEN_SEQUENCE_BYTES, 0x61)));
    expect(splitter.heldBytes()).toBe(opener.length + MAX_OPEN_SEQUENCE_BYTES);
    items.push(...splitter.push(Buffer.from("more")));
    expect(splitter.heldBytes()).toBe(0);
    const bytes = Buffer.concat(items.flatMap((i) => (i.kind === "bytes" ? [i.data] : [])));
    expect(bytes.length).toBe(opener.length + MAX_OPEN_SEQUENCE_BYTES + 4);
    expect(bytes.subarray(0, opener.length).toString("latin1")).toBe(opener);
  });

  it("holds a lone ESC at the end of a chunk until the next one decides", () => {
    const splitter = new Rex1Splitter(NONCE);
    expect(splitter.push(Buffer.from("a\x1b"))).toEqual([{ kind: "bytes", data: Buffer.from("a") }]);
    expect(splitter.heldBytes()).toBe(1);
    expect(splitter.push(Buffer.from("[0m"))).toEqual([{ kind: "bytes", data: Buffer.from("\x1b[0m") }]);
  });

  it("passes a bare opener a program printed through in order, holding nothing", () => {
    const splitter = new Rex1Splitter(NONCE);
    const first = "log 1\r\n\x1b_rex1;\x1b[0mlog 2\r\n";
    expect(bytesOf(splitter.push(Buffer.from(first, "latin1")))).toBe(first);
    expect(splitter.heldBytes()).toBe(0);
    const second = trace(
      splitter.push(Buffer.concat([Buffer.from("\x1b[33mwarn\x1b[0m\r\n"), encodeRex1(NONCE, resize)])),
    );
    expect(second.bytes).toBe("\x1b[33mwarn\x1b[0m\r\n");
    expect(second.log).toEqual([`@${second.bytes.length} ${JSON.stringify(resize)}`]);
    expect(splitter.heldBytes()).toBe(0);
    const together = run([Buffer.concat([Buffer.from("\x1b_rex1;"), encodeRex1(NONCE, resize)])]);
    expect(together.bytes).toBe("\x1b_rex1;");
    expect(together.messages).toEqual([resize]);
  });

  it("holds a bare opener at the end of a chunk only until the next byte decides", () => {
    const splitter = new Rex1Splitter(NONCE);
    expect(bytesOf(splitter.push(Buffer.from("x\x1b_rex1;")))).toBe("x");
    expect(splitter.heldBytes()).toBe("\x1b_rex1;".length);
    const next = trace(splitter.push(encodeRex1(NONCE, { type: "child_exited", exit_code: 1 })));
    expect(next.bytes).toBe("\x1b_rex1;");
    expect(next.log).toEqual([`@7 {"type":"child_exited","exit_code":1}`]);
    expect(splitter.heldBytes()).toBe(0);
    const lines = new Rex1Splitter(NONCE);
    lines.push(Buffer.from("before\r\n\x1b_rex1;"));
    const line = Buffer.from("\x1b[32mINFO\x1b[0m request served in 12 ms\r\n", "latin1");
    expect(bytesOf(lines.push(line))).toBe(`\x1b_rex1;${line.toString("latin1")}`);
    expect(lines.heldBytes()).toBe(0);
  });

  it("splits plain output and messages", () => {
    const input = Buffer.from(`abc\x1b_rex1;42;{"type":"resize","cols":80,"rows":24,"owner":null}\x1b\\def`);
    const result = run([input], 42n);
    expect(result.bytes).toBe("abcdef");
    expect(result.messages).toEqual([{ type: "resize", cols: 80, rows: 24, owner: null }]);
  });

  it("gives the same message at every two-chunk cut", () => {
    const input = Buffer.from(`x\x1b_rex1;7;{"type":"child_exited","exit_code":3}\x1b\\y\x1b[31mz`);
    for (let cut = 0; cut <= input.length; cut += 1) {
      const result = run([input.subarray(0, cut), input.subarray(cut)], 7n);
      expect(result.bytes).toBe("xy\x1b[31mz");
      expect(result.messages).toEqual([{ type: "child_exited", exit_code: 3 }]);
      expect(result.held).toBe(0);
    }
  });

  it("keeps a terminated look-alike with another nonce as program bytes", () => {
    const lookalike = `\x1b_rex1;99;{"type":"resize","cols":1,"rows":1}\x1b\\`;
    const result = run([Buffer.from(lookalike)], 42n);
    expect(result.bytes).toBe(lookalike);
    expect(result.messages).toEqual([]);
  });

  it("passes other escape sequences through, including ones that start like a message", () => {
    const input = `\x1b[1m\x1b_G\x1b\\\x1b_rex2;1;x\x1b\\\x1b\x1b_rex1;5;{"type":"child_exited","exit_code":0}\x1b\\`;
    const result = run([Buffer.from(input)], 5n);
    expect(result.bytes).toBe("\x1b[1m\x1b_G\x1b\\\x1b_rex2;1;x\x1b\\\x1b");
    expect(result.messages).toEqual([{ type: "child_exited", exit_code: 0 }]);
  });

  it("takes a theme message", () => {
    const input = `\x1b_rex1;1;{"type":"theme","background":"#101010","palette":["1=ff0000","2=00ff00"]}\x1b\\`;
    const result = run([Buffer.from(input)], 1n);
    expect(result.bytes).toBe("");
    expect(result.messages).toEqual([{ type: "theme", background: "#101010", palette: ["1=ff0000", "2=00ff00"] }]);
  });

  it("releases an unfinished message as program bytes once the next bytes show it is not one", () => {
    const splitter = new Rex1Splitter(3n);
    expect(bytesOf(splitter.push(Buffer.from(`a\x1b_rex1;3;{"type":`)))).toBe("a");
    expect(bytesOf(splitter.push(Buffer.from(SENTINEL, "latin1")))).toBe(`\x1b_rex1;3;{"type":${SENTINEL}`);
    expect(splitter.heldBytes()).toBe(0);
  });

  it("keeps an ESC inside a body that is not the terminator in its place, and lets it start a message", () => {
    const input = Buffer.from("\x1b_rex1;5;ab\x1b[31mz");
    for (let cut = 0; cut <= input.length; cut += 1) {
      const result = run([input.subarray(0, cut), input.subarray(cut)], 5n);
      expect(result.bytes).toBe(input.toString("latin1"));
      expect(result.messages).toEqual([]);
      expect(result.held).toBe(0);
    }
    const nested = run([Buffer.from(`\x1b_rex1;5;ab\x1b\x1b_rex1;5;{"type":"child_exited","exit_code":4}\x1b\\z`)], 5n);
    expect(nested.bytes).toBe("\x1b_rex1;5;ab\x1bz");
    expect(nested.messages).toEqual([{ type: "child_exited", exit_code: 4 }]);
  });

  it("agrees with the reference on random streams, whole, byte by byte and in pieces", () => {
    const fragments = [
      "\x1b_rex1;7;",
      "\x1b_rex1;8;",
      "\x1b_rex1;77;",
      "\x1b_rex1;",
      "\x1b_rex",
      "\x1b",
      "\\",
      "\x1b\\",
      "[",
      "_",
      ";",
      "abc",
      "\x1b[31m",
      "\x1b_G",
      "7;",
      `{"type":"child_exited","exit_code":2}`,
      `{"type":"resize","cols":3,"rows":2,"owner":"o"}`,
      `{"type":`,
      "not json",
      `\x1b_rex1;7;{"type":"child_exited","exit_code":5}\x1b\\`,
    ];
    const random = seeded(0x5eed0f57);
    let messages = 0;
    let lookalikes = 0;
    for (let round = 0; round < 1500; round += 1) {
      const parts: Buffer[] = [];
      const count = 1 + random(16);
      for (let k = 0; k < count; k += 1) {
        parts.push(
          random(10) === 0 ? Buffer.from([random(256)]) : Buffer.from(fragments[random(fragments.length)] ?? ""),
        );
      }
      const input = Buffer.concat(parts);
      const want = agreesWithReference(input, 7n, input.length <= 64 || round % 100 === 0, random);
      messages += want.log.length;
      if (want.bytes.includes("\x1b_rex1;")) lookalikes += 1;
    }
    expect(messages).toBeGreaterThan(100);
    expect(lookalikes).toBeGreaterThan(100);
  });

  it("takes a body of exactly 64 KiB as a message, and one byte more as program bytes", () => {
    const head = `{"type":"child_exited","exit_code":9,"pad":"`;
    const tail = `"}`;
    const opener = "x\x1b_rex1;7;";
    for (const bodyLength of [
      MAX_OPEN_SEQUENCE_BYTES - 1,
      MAX_OPEN_SEQUENCE_BYTES,
      MAX_OPEN_SEQUENCE_BYTES + 1,
      MAX_OPEN_SEQUENCE_BYTES + 2,
    ]) {
      const input = Buffer.from(
        `${opener}${head}${"p".repeat(bodyLength - head.length - tail.length)}${tail}\x1b\\y`,
        "latin1",
      );
      const want = referenceSplit(input, 7n);
      if (bodyLength <= MAX_OPEN_SEQUENCE_BYTES) {
        expect(want.log).toHaveLength(1);
        expect(want.log[0]).toMatch(/^@1 /);
        expect(want.bytes).toBe("xy");
      } else {
        expect(want.log).toEqual([]);
        expect(want.bytes).toBe(input.toString("latin1"));
      }
      expect(splitAll(input, [], 7n)).toEqual(want);
      const limitAt = opener.length + MAX_OPEN_SEQUENCE_BYTES;
      for (let cut = limitAt - 2; cut <= limitAt + 2; cut += 1) {
        expect(splitAll(input, [cut, input.length], 7n)).toEqual(want);
      }
    }
  });

  it("hands contiguous program output out as one piece, escape sequences and all", () => {
    const cases: Array<{ input: string; pieces: number; messages: number; held: number }> = [
      { input: "\x1b[31mred\x1b[0m", pieces: 1, messages: 0, held: 0 },
      { input: "a\x1b[1;32mb\x1b[0m\x1b]0;title\x07\x1b_G\x1b\\c", pieces: 1, messages: 0, held: 0 },
      { input: "c\x1b[0m\x1b", pieces: 1, messages: 0, held: 1 },
      { input: "x\x1b_rex1;8;{}\x1b\\y\x1b_rex1;7;ab\x1b[0mz", pieces: 1, messages: 0, held: 0 },
      {
        input: `\x1b[1mA\x1b_rex1;7;{"type":"child_exited","exit_code":0}\x1b\\\x1b[0mB`,
        pieces: 2,
        messages: 1,
        held: 0,
      },
      { input: `\x1b[2Jq\x1b_rex1;7;{"ty`, pieces: 1, messages: 0, held: 13 },
    ];
    for (const c of cases) {
      const splitter = new Rex1Splitter(7n);
      const items = splitter.push(Buffer.from(c.input, "latin1"));
      expect(items.filter((i) => i.kind === "bytes")).toHaveLength(c.pieces);
      expect(items.filter((i) => i.kind === "message")).toHaveLength(c.messages);
      expect(splitter.heldBytes()).toBe(c.held);
    }
    const words: string[] = [];
    for (let i = 0; i < 2000; i += 1) words.push(`\x1b[3${i % 8}mword${i}\x1b[0m `);
    const big = Buffer.from(words.join(""), "latin1");
    const items = new Rex1Splitter(7n).push(big);
    expect(items).toHaveLength(1);
    expect(bytesOf(items)).toBe(big.toString("latin1"));
  });

  it("splits a MiB of packed openers in well under a second", () => {
    const pack = (unit: string): Buffer => {
      const one = Buffer.from(unit, "latin1");
      const chunk = Buffer.alloc(65_536, 0x20);
      for (let at = 0; at + one.length <= chunk.length; at += one.length) one.copy(chunk, at);
      return chunk;
    };
    for (const unit of ["\x1b_rex1;", `\x1b_rex1;${NONCE};`]) {
      const chunk = pack(unit);
      const splitter = new Rex1Splitter(NONCE);
      let out = 0;
      const started = performance.now();
      for (let i = 0; i < 16; i += 1) out += bytesOf(splitter.push(chunk)).length;
      const elapsed = performance.now() - started;
      expect(elapsed).toBeLessThan(1000);
      expect(out + splitter.heldBytes()).toBe(16 * chunk.length);
      expect(splitter.heldBytes()).toBeLessThanOrEqual(unit.length + (chunk.length % unit.length));
    }
  }, 60_000);
});
