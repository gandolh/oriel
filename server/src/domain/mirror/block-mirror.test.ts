import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResizeMessage } from "../../lib/rex1.js";
import { escapedErrors } from "../../testing/escapedErrors.js";
import { rowsDrawnBy, rowsOf, snapshotOf, terminalOf, testGhostty } from "../../testing/ghostty.js";
import { kittyPicture } from "../../testing/kitty-picture.js";
import { recordingLogger } from "../../testing/recordingLogger.js";
import { waitFor } from "../../testing/waitFor.js";
import { BlockMirror, type BlockMirrorOptions, type MirrorSnapshot, type MirrorState } from "./block-mirror.js";
import { Ghostty, GhosttyError, GhosttyTerminal } from "./ghostty/binding.js";

interface Script {
  vt: string;
  vtCalls: number;
  vtFail: boolean;
  vtDelayMs: number;
  restarts: number;
}

const resize = (cols = 20, rows = 5): ResizeMessage => ({ type: "resize", cols, rows });
const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const buf = (text: string): Buffer => Buffer.from(text, "utf8");

let mirrors: BlockMirror[] = [];

afterEach(() => {
  for (const mirror of mirrors) mirror.dispose();
  mirrors = [];
  vi.restoreAllMocks();
});

function setup(
  script: Partial<Script> = {},
  options: Partial<BlockMirrorOptions> = {},
): { mirror: BlockMirror; script: Script } {
  const state: Script = { vt: "one\r\ntwo\r\n", vtCalls: 0, vtFail: false, vtDelayMs: 0, restarts: 0, ...script };
  const mirror = new BlockMirror({
    ghostty: testGhostty(),
    format: {
      async vt() {
        state.vtCalls += 1;
        if (state.vtDelayMs) await tick(state.vtDelayMs);
        if (state.vtFail) throw new Error("scripted");
        return state.vt;
      },
    },
    restart: () => {
      state.restarts += 1;
    },
    quietMs: 25,
    ...options,
  });
  mirrors.push(mirror);
  return { mirror, script: state };
}

/** Opens the mirror on a snapshot of a terminal of `size` that was written `text`. */
function live(mirror: BlockMirror, text = "one\r\ntwo\r\n", size: ResizeMessage = resize()): void {
  mirror.open(size, snapshotOf(text, size.cols, size.rows));
  expect(mirror.getState()).toBe("live");
}

function taken(mirror: BlockMirror): MirrorSnapshot {
  const snapshot = mirror.snapshot();
  if (!snapshot) throw new Error("no snapshot");
  return snapshot;
}

/** The rows a viewer draws from a snapshot, then whatever came after it. */
function shown(snapshot: MirrorSnapshot, ...after: Buffer[]): string[] {
  return rowsDrawnBy(
    Buffer.concat([buf(snapshot.data), snapshot.continuation, ...after]),
    snapshot.cols,
    snapshot.rows,
  );
}

const rowsOfMirror = (mirror: BlockMirror): string[] => shown(taken(mirror));

describe("decoding Rex's snapshot", () => {
  it("draws the same screen, history and styles as the terminal the snapshot was made from", () => {
    const history = Array.from({ length: 300 }, (_, i) => `\x1b[3${i % 8}mline ${i}\x1b[0m`).join("\r\n");
    const text = `${history}\r\n\x1b[1;31mred\x1b[0m 日本 é \u{1F642}\r\n\x1b[4mlast\x1b[0m`;
    const source = terminalOf(text, 40, 10);
    const { mirror, script } = setup();
    mirror.open(resize(40, 10), source.encodeSnapshot());
    const snapshot = taken(mirror);
    expect(snapshot).toMatchObject({ cols: 40, rows: 10, epoch: 1, position: 0 });
    expect(shown(snapshot)).toEqual(rowsOf(source));
    const drawn = terminalOf(snapshot.data, 40, 10);
    expect(drawn.formatVt().toString()).toBe(source.formatVt().toString());
    drawn.free();
    source.free();
    expect(script.vtCalls).toBe(0);
  });

  it("keeps 5,000 lines of a longer history", () => {
    const lines = Array.from({ length: 7000 }, (_, i) => `row ${i}`).join("\r\n");
    const { mirror } = setup();
    live(mirror, lines, resize(20, 5));
    const rows = rowsOfMirror(mirror);
    expect(rows.at(-1)).toBe("row 6999");
    expect(rows.length).toBeLessThanOrEqual(5005);
    expect(rows.length).toBeGreaterThan(4000);
    rows.forEach((row, i) => expect(row).toBe(`row ${7000 - rows.length + i}`));
  });

  it("takes every program byte after the snapshot, a character split between chunks included", () => {
    const { mirror } = setup();
    live(mirror);
    const bytes = buf("é\r\n");
    mirror.bytes(buf("three\r\n"));
    mirror.bytes(bytes.subarray(0, 1));
    mirror.bytes(bytes.subarray(1));
    expect(taken(mirror).position).toBe(7 + bytes.length);
    expect(rowsOfMirror(mirror)).toEqual(["one", "two", "three", "é"]);
  });

  it("finishes a sequence the snapshot cut, and gives a joining viewer the unfinished part", () => {
    const { mirror } = setup();
    live(mirror, "plain \x1b[3");
    const cut = taken(mirror);
    expect(cut.continuation.toString()).toBe("\x1b[3");
    mirror.bytes(buf("1mX"));
    const after = taken(mirror);
    expect(after.continuation).toHaveLength(0);
    expect(shown(cut, buf("1mX"))).toEqual(["plain X"]);
    expect(after.data).toContain("\x1b[38;5;1mX");
  });

  it("sizes the copy as Rex's resize says when the snapshot's size differs", () => {
    const { mirror } = setup();
    mirror.open(resize(30, 8), snapshotOf("hello", 20, 5));
    expect(taken(mirror)).toMatchObject({ cols: 30, rows: 8 });
    expect(rowsOfMirror(mirror)).toEqual(["hello"]);
  });
});

describe("Rex's redraw as the fallback seed", () => {
  it("seeds from the vt redraw when the snapshot doesn't decode, and logs why", async () => {
    const logs: string[] = [];
    const { mirror, script } = setup({}, { logger: recordingLogger(logs) });
    const damaged = snapshotOf("lost\r\n").subarray(0, 40);
    mirror.open(resize(), damaged);
    expect(mirror.getState()).toBe("opening");
    await waitFor(() => mirror.getState() === "live", "the fallback seed");
    expect(script.vtCalls).toBe(1);
    expect(rowsOfMirror(mirror)).toEqual(["one", "two"]);
    expect(logs.some((line) => line.startsWith("warn Rex's snapshot didn't decode"))).toBe(true);
  });

  it("seeds from the vt redraw when the snapshot was over the limit", async () => {
    const { mirror, script } = setup();
    mirror.open(resize(), null);
    await waitFor(() => mirror.getState() === "live", "the fallback seed");
    expect(script.vtCalls).toBe(1);
  });

  it("applies the bytes and resizes that came during the read after the redraw", async () => {
    const { mirror } = setup({ vtDelayMs: 40 });
    const sizes: string[] = [];
    mirror.onResize(({ cols, rows }) => sizes.push(`${cols}x${rows}`));
    mirror.open(resize(), null);
    mirror.bytes(buf("during\r\n"));
    mirror.resize(resize(30, 8));
    await waitFor(() => mirror.getState() === "live", "live");
    const snapshot = taken(mirror);
    expect(snapshot).toMatchObject({ cols: 30, rows: 8, position: 0 });
    expect(shown(snapshot)).toEqual(["one", "two", "during"]);
    expect(sizes).toEqual([]);
  });

  it("keeps a failed seed opening, holds output within its cap, and seeds on the next retry", async () => {
    const { mirror, script } = setup({ vtFail: true }, { openingBufferBytes: 16 });
    mirror.open(resize(), null);
    await waitFor(() => script.vtCalls === 1, "the first read");
    await tick(5);
    mirror.bytes(buf("x".repeat(100)));
    expect(mirror.getState()).toBe("opening");
    script.vtFail = false;
    mirror.resumePendingWork();
    await waitFor(() => mirror.getState() === "live", "a seed after the retry");
    expect(rowsOfMirror(mirror)).toEqual(["one", "two"]);
  });

  it("seeds again at the next quiet moment after output, when the read failed, and not while nothing happens", async () => {
    const { mirror, script } = setup({ vtFail: true });
    mirror.open(resize(), null);
    await waitFor(() => script.vtCalls === 1, "the first read");
    await tick(100);
    expect(script.vtCalls).toBe(1);
    script.vtFail = false;
    mirror.bytes(buf("late\r\n"));
    await waitFor(() => mirror.getState() === "live", "a seed at the quiet moment");
    expect(script.vtCalls).toBe(2);
  });

  it("redraws again when quiet after a read that dropped output past the cap", async () => {
    const { mirror, script } = setup({ vtDelayMs: 30 }, { openingBufferBytes: 16 });
    mirror.open(resize(), null);
    mirror.bytes(buf("x".repeat(100)));
    await waitFor(() => script.vtCalls === 2 && mirror.getState() === "live", "a second redraw when quiet");
    expect(rowsOfMirror(mirror)).toEqual(["one", "two"]);
  });
});

describe("pictures", () => {
  // Rex moves the cursor past the picture's 4 rows; this build drops the picture and leaves the cursor.
  const rexRows = "IMG\r\n\r\n\r\n\r\nAFTER\r\nnext\r\n";

  it("draws the rows after a 4-row picture too high, then Rex's rows once quiet, with a redraw", async () => {
    const { mirror, script } = setup({ vt: rexRows }, { quietMs: 40 });
    live(mirror, "IMG\r\n", resize(20, 10));
    const redraws: number[] = [];
    mirror.onRedraw((epoch) => redraws.push(epoch));
    const picture = kittyPicture();
    mirror.bytes(buf(picture.slice(0, 5000)));
    mirror.bytes(buf(`${picture.slice(5000)}AFTER\r\nnext\r\n`));
    expect(rowsOfMirror(mirror)).toEqual(["IMG", "AFTER", "next"]);
    await waitFor(() => redraws.length === 1, "a redraw from Rex");
    expect(script.vtCalls).toBe(1);
    expect(rowsOfMirror(mirror)).toEqual(rowsDrawnBy(rexRows, 20, 10));
    expect(rowsOfMirror(mirror)).toEqual(["IMG", "", "", "", "AFTER", "next"]);
  });

  it("finds a picture's command split between two chunks", async () => {
    const { mirror, script } = setup({ vt: rexRows });
    live(mirror, "IMG\r\n", resize(20, 10));
    const picture = kittyPicture();
    mirror.bytes(buf(picture.slice(0, 2)));
    mirror.bytes(buf(picture.slice(2)));
    await waitFor(() => script.vtCalls === 1 && mirror.currentEpoch() === 2, "a redraw from Rex");
    expect(rowsOfMirror(mirror)).toEqual(rowsDrawnBy(rexRows, 20, 10));
  });

  it("never reads the redraw after ordinary output", async () => {
    const { mirror, script } = setup();
    live(mirror);
    for (let i = 0; i < 200; i += 1) mirror.bytes(buf(`\x1b[3${i % 8}mline ${i}\x1b[0m\x1b]0;title\x07\r\n`));
    await tick(80);
    expect(script.vtCalls).toBe(0);
  });
});

describe("faults", () => {
  it("starts the stream over after a trap, ignores the old stream's bytes, and decodes the next in a new instance", () => {
    const logs: string[] = [];
    const { mirror, script } = setup({}, { logger: recordingLogger(logs) });
    live(mirror);
    const states: MirrorState[] = [];
    mirror.onState((state) => states.push(state));
    // The bytes handed to the wasm from 8 bytes before the end of its memory: its read runs past the end and traps.
    let end = 0;
    vi.spyOn(Ghostty.prototype, "scratchFor").mockImplementationOnce(function (this: Ghostty) {
      end = this.memoryBytes();
      return end - 8;
    });
    vi.spyOn(Ghostty.prototype, "bytes").mockImplementationOnce(() => new Uint8Array(end + 64));
    mirror.bytes(buf("x".repeat(64)));
    expect(end).toBeGreaterThan(0);
    expect(script.restarts).toBe(1);
    expect(states).toEqual(["opening"]);
    expect(mirror.snapshot()).toBeNull();
    expect(logs).toContainEqual(
      "error the mirror's terminal failed while writing output (memory access out of bounds); its stream starts over",
    );
    mirror.bytes(buf("old stream"));
    mirror.startOver();
    live(mirror, "fresh\r\n");
    expect(rowsOfMirror(mirror)).toEqual(["fresh"]);
    expect(script.restarts).toBe(1);
  });

  it("starts the stream over when libghostty refuses a resize", () => {
    const { mirror, script } = setup();
    live(mirror);
    vi.spyOn(GhosttyTerminal.prototype, "resize").mockImplementationOnce(() => {
      throw new GhosttyError("terminal_resize", "OUT_OF_MEMORY");
    });
    mirror.resize(resize(30, 8));
    expect(script.restarts).toBe(1);
    expect(mirror.getState()).toBe("opening");
  });

  it("starts the stream over when the screen can't be written out for a viewer", () => {
    const { mirror, script } = setup();
    live(mirror);
    vi.spyOn(GhosttyTerminal.prototype, "formatVt").mockImplementationOnce(() => {
      throw new GhosttyError("formatter_format_alloc", "OUT_OF_MEMORY");
    });
    expect(mirror.snapshot()).toBeNull();
    expect(script.restarts).toBe(1);
  });

  it("lets nothing escape from listeners or a read that fails late", async () => {
    const escaped = await escapedErrors(async () => {
      const { mirror } = setup({ vtFail: true, vtDelayMs: 10 });
      mirror.onState(() => {
        throw new Error("listener");
      });
      mirror.open(resize(), null);
      mirror.dispose();
      await tick(30);
    });
    expect(escaped).toEqual([]);
  });
});

describe("a block too large to keep", () => {
  it("keeps no copy over 2,000,000 cells, follows its size, and starts the stream over once it shrinks", () => {
    const { mirror, script } = setup();
    const states: string[] = [];
    mirror.onState((state) => states.push(`${state} ${mirror.size().cols}x${mirror.size().rows}`));
    mirror.open(resize(2001, 1000), snapshotOf("", 20, 5));
    expect(mirror.getState()).toBe("too_large");
    expect(mirror.snapshot()).toBeNull();
    mirror.bytes(buf("ignored"));
    mirror.resize(resize(5000, 5000));
    mirror.resize(resize(80, 24));
    expect(states).toEqual(["too_large 2001x1000", "too_large 5000x5000", "opening 80x24"]);
    expect(script.restarts).toBe(1);
    expect(script.vtCalls).toBe(0);
    mirror.startOver();
    live(mirror, "back\r\n", resize(80, 24));
    expect(rowsOfMirror(mirror)).toEqual(["back"]);
  });

  it("drops the copy of a live block that grows past the limit", () => {
    const { mirror } = setup();
    live(mirror);
    mirror.resize(resize(2000, 1001));
    expect(mirror.getState()).toBe("too_large");
    expect(mirror.snapshot()).toBeNull();
    expect(mirror.since(mirror.currentEpoch(), 0)).toEqual(Buffer.alloc(0));
  });

  it("keeps a block of exactly 2,000,000 cells", () => {
    const { mirror } = setup();
    live(mirror, "", resize(2000, 1000));
    expect(mirror.getState()).toBe("live");
  });
});

describe("joining", () => {
  it("draws the primary screen and then the alternate one while a full-screen program is up", () => {
    const main = Array.from({ length: 30 }, (_, i) => `main ${i}`).join("\r\n");
    const { mirror } = setup();
    live(mirror, `${main}\r\n\x1b[?1049h\x1b[HALT SCREEN`, resize(20, 5));
    mirror.bytes(buf("\x1b[2;1Hmore"));
    const snapshot = taken(mirror);
    expect(shown(snapshot)).toEqual(["ALT SCREEN", "more"]);
    const behind = shown(snapshot, buf("\x1b[?1049l"));
    expect(behind).toContain("main 0");
    expect(behind.at(-1)).toBe("main 29");
  });

  it("gives a snapshot and then the bytes after it with no gap or overlap while output flows", () => {
    const { mirror } = setup();
    live(mirror, "");
    const heard: Array<{ position: number; length: number }> = [];
    mirror.onOutput((output) => heard.push({ position: output.position, length: output.data.length }));
    let snapshot: MirrorSnapshot | null = null;
    for (let i = 0; i < 300; i += 1) {
      mirror.bytes(buf(`\x1b[3${i % 8}mline ${i}\x1b[0m\r\n`));
      if (i === 150) snapshot = taken(mirror);
    }
    if (!snapshot) throw new Error("no snapshot");
    const tail = mirror.since(snapshot.epoch, snapshot.position);
    if (!tail) throw new Error("no tail");
    expect(shown(snapshot, tail)).toEqual(rowsOfMirror(mirror));
    expect(rowsOfMirror(mirror).at(-1)).toBe("line 299");
    let next = 0;
    for (const chunk of heard) {
      expect(chunk.position).toBe(next);
      next += chunk.length;
    }
  });

  it("refuses a stale epoch, a position ahead of the output and one that fell out of the buffer", () => {
    const { mirror } = setup({}, { recentOutputBytes: 20 });
    live(mirror);
    const epoch = mirror.currentEpoch();
    expect(mirror.since(epoch, 0)).toEqual(Buffer.alloc(0));
    mirror.bytes(buf("0123456789"));
    mirror.bytes(buf("abcdefghij"));
    mirror.bytes(buf("KLMNOPQRST"));
    expect(mirror.since(epoch, 10)?.toString()).toBe("abcdefghijKLMNOPQRST");
    expect(mirror.since(epoch, 14)?.toString()).toBe("efghijKLMNOPQRST");
    expect(mirror.since(epoch, 0)).toBeNull();
    expect(mirror.since(epoch, 31)).toBeNull();
    expect(mirror.since(epoch + 1, 10)).toBeNull();
    expect(mirror.since(epoch - 1, 10)).toBeNull();
  });

  it("announces a redraw with a new epoch after every seed, and goes back to opening on a fresh stream", () => {
    const { mirror } = setup();
    const epochs: number[] = [];
    mirror.onRedraw((epoch) => epochs.push(epoch));
    live(mirror);
    const epoch = mirror.currentEpoch();
    mirror.startOver();
    expect(mirror.getState()).toBe("opening");
    expect(mirror.snapshot()).toBeNull();
    expect(mirror.since(epoch, 0)).toBeNull();
    live(mirror);
    expect(epochs).toHaveLength(2);
    expect(epochs[1]).toBeGreaterThan(epochs[0] ?? 0);
  });
});

describe("events", () => {
  it("keeps the latest theme and the exit code", () => {
    const { mirror } = setup();
    mirror.setTheme({ type: "theme", foreground: "ffffff" });
    mirror.setTheme({ type: "theme", background: "000000" });
    mirror.childExited(7);
    expect(mirror.theme()).toMatchObject({ background: "000000" });
    expect(mirror.exitCode()).toBe(7);
  });

  it("announces a theme, an exit and a live resize in stream order with the output", () => {
    const { mirror } = setup();
    const events: string[] = [];
    mirror.onOutput((o) => events.push(`bytes ${o.data.toString()}`));
    mirror.onResize(({ cols, rows }) => events.push(`resize ${cols}x${rows}`));
    mirror.onTheme((t) => events.push(`theme ${t.foreground ?? ""}`));
    mirror.onExit((code) => events.push(`exit ${code}`));
    live(mirror, "", resize(30, 8));
    mirror.bytes(buf("a"));
    mirror.resize(resize(40, 10));
    mirror.bytes(buf("b"));
    mirror.setTheme({ type: "theme", foreground: "ffffff" });
    mirror.childExited(3);
    expect(events).toEqual(["bytes a", "resize 40x10", "bytes b", "theme ffffff", "exit 3"]);
    expect(taken(mirror)).toMatchObject({ cols: 40, rows: 10 });
    expect(mirror.size()).toEqual({ cols: 40, rows: 10 });
  });
});
