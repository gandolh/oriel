import xtermHeadless, { type Terminal as HeadlessTerminal } from "@xterm/headless";
import { afterEach, describe, expect, it } from "vitest";
import type { ResizeMessage } from "../../lib/rex1.js";
import { escapedErrors } from "../../testing/escapedErrors.js";
import { recordingLogger } from "../../testing/recordingLogger.js";
import { waitFor } from "../../testing/waitFor.js";
import { BlockMirror, type BlockMirrorOptions, type FormatSource, type MirrorOutput } from "./block-mirror.js";

const { Terminal } = xtermHeadless;

interface Script {
  vt: string;
  text: string;
  vtCalls: number;
  textCalls: number;
  vtFail: boolean;
  vtDelayMs: number;
  textDelayMs: number;
  onText: (() => void) | null;
}

const resize = (cols = 20, rows = 5): ResizeMessage => ({ type: "resize", cols, rows });
const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const buf = (text: string): Buffer => Buffer.from(text, "utf8");

let mirrors: BlockMirror[] = [];

afterEach(() => {
  for (const mirror of mirrors) mirror.dispose();
  mirrors = [];
});

function setup(
  script: Partial<Script> = {},
  options: Partial<BlockMirrorOptions> = {},
): { mirror: BlockMirror; script: Script } {
  const state: Script = {
    vt: "one\r\ntwo\r\n",
    text: "one\ntwo",
    vtCalls: 0,
    textCalls: 0,
    vtFail: false,
    vtDelayMs: 0,
    textDelayMs: 0,
    onText: null,
    ...script,
  };
  const format: FormatSource = {
    async vt() {
      state.vtCalls += 1;
      if (state.vtDelayMs) await tick(state.vtDelayMs);
      if (state.vtFail) throw new Error("scripted");
      return state.vt;
    },
    async text() {
      state.textCalls += 1;
      state.onText?.();
      if (state.textDelayMs) await tick(state.textDelayMs);
      return state.text;
    },
  };
  const mirror = new BlockMirror({ format, quietMs: 25, ...options });
  mirrors.push(mirror);
  return { mirror, script: state };
}

async function live(mirror: BlockMirror, size: ResizeMessage = resize()): Promise<void> {
  mirror.open(size);
  await waitFor(() => mirror.getState() === "live", "the mirror to be live");
}

function lines(term: HeadlessTerminal): string[] {
  const out: string[] = [];
  const b = term.buffer.active;
  for (let y = 0; y < b.length; y += 1) out.push(b.getLine(y)?.translateToString(true).trimEnd() ?? "");
  while (out.at(-1) === "") out.pop();
  return out;
}

async function screenAt(cols: number, rows: number, ...parts: Array<string | Buffer>): Promise<string[]> {
  const term = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true });
  for (const part of parts) await new Promise<void>((resolve) => term.write(part, resolve));
  const result = lines(term);
  term.dispose();
  return result;
}

const restore = (...parts: Array<string | Buffer>): Promise<string[]> => screenAt(20, 5, ...parts);

describe("seeding", () => {
  it("starts opening, seeds from the vt redraw at the snapshot's end, then takes every program byte", async () => {
    const { mirror, script } = setup();
    expect(mirror.getState()).toBe("opening");
    expect(await mirror.snapshot()).toBeNull();
    await live(mirror);
    mirror.bytes(buf("three\r\n"));
    const snap = await mirror.snapshot();
    expect(snap).toMatchObject({ cols: 20, rows: 5, epoch: 1, position: 7 });
    expect(await restore(snap?.data ?? "")).toEqual(["one", "two", "three"]);
    expect(script.vtCalls).toBe(1);
  });

  it("applies the bytes that arrived during the format call after the redraw", async () => {
    const { mirror } = setup({ vtDelayMs: 40 });
    mirror.open(resize());
    mirror.bytes(buf("during\r\n"));
    await waitFor(() => mirror.getState() === "live", "live");
    const snap = await mirror.snapshot();
    expect(await restore(snap?.data ?? "")).toEqual(["one", "two", "during"]);
    expect(snap?.position).toBe(0);
  });

  it("goes live while output keeps flowing through the seed, with no gap", async () => {
    const { mirror } = setup({ vt: "", vtDelayMs: 20 }, { openingBufferBytes: 256 * 1024 * 1024, quietMs: 60_000 });
    let sent = 0;
    let liveAt: number | null = null;
    const started = performance.now();
    mirror.open(resize());
    const done = new Promise<void>((resolve) => {
      const feed = (): void => {
        mirror.bytes(buf(`L${sent}\r\n`));
        sent += 1;
        if (liveAt === null && mirror.getState() === "live") liveAt = sent;
        const stop = liveAt !== null ? sent >= liveAt + 200 : performance.now() - started > 1500;
        if (stop) resolve();
        else setImmediate(feed);
      };
      feed();
    });
    await done;
    expect(liveAt).not.toBeNull();
    const snap = await mirror.snapshot();
    const shown = await restore(snap?.data ?? "");
    expect(shown.at(-1)).toBe(`L${sent - 1}`);
    const numbers = shown.map((line) => Number(line.slice(1)));
    const first = numbers[0] ?? Number.NaN;
    numbers.forEach((n, i) => expect(n).toBe(first + i));
  });

  it("keeps a failed seed opening, holds output within its cap, and seeds on the next retry", async () => {
    const { mirror, script } = setup({ vtFail: true }, { openingBufferBytes: 16 });
    mirror.open(resize());
    await waitFor(() => script.vtCalls === 1, "the first read");
    await tick(5);
    mirror.bytes(buf("x".repeat(100)));
    expect(mirror.getState()).toBe("opening");
    script.vtFail = false;
    mirror.resumePendingWork();
    await waitFor(() => mirror.getState() === "live", "a seed after the retry");
    expect(await restore((await mirror.snapshot())?.data ?? "")).toEqual(["one", "two"]);
  });

  it("seeds again at the next quiet moment after output arrives, when the first read failed", async () => {
    const { mirror, script } = setup({ vtFail: true });
    mirror.open(resize());
    await waitFor(() => script.vtCalls === 1, "the first read");
    await tick(10);
    script.vtFail = false;
    mirror.bytes(buf("late\r\n"));
    await waitFor(() => mirror.getState() === "live", "a seed at the quiet moment");
    expect(script.vtCalls).toBe(2);
  });

  it("does not keep trying while nothing happens", async () => {
    const { mirror, script } = setup({ vtFail: true });
    mirror.open(resize());
    await waitFor(() => script.vtCalls === 1, "the first read");
    await tick(120);
    expect(script.vtCalls).toBe(1);
    expect(mirror.getState()).toBe("opening");
  });

  it("goes back to opening on a fresh stream, with a new epoch", async () => {
    const { mirror } = setup();
    await live(mirror);
    const epoch = mirror.currentEpoch();
    mirror.startOver();
    expect(mirror.getState()).toBe("opening");
    expect(mirror.currentEpoch()).toBeGreaterThan(epoch);
    expect(await mirror.snapshot()).toBeNull();
    expect(mirror.since(epoch, 0)).toBeNull();
  });

  it("keeps the latest theme and the exit code", async () => {
    const { mirror } = setup();
    mirror.setTheme({ type: "theme", foreground: "ffffff" });
    mirror.setTheme({ type: "theme", background: "000000" });
    mirror.childExited(7);
    expect(mirror.theme()).toMatchObject({ background: "000000" });
    expect(mirror.exitCode()).toBe(7);
  });

  it("parses a character split between two chunks", async () => {
    const { mirror } = setup();
    await live(mirror);
    const bytes = buf("é\r\n");
    mirror.bytes(bytes.subarray(0, 1));
    mirror.bytes(bytes.subarray(1));
    expect(await restore((await mirror.snapshot())?.data ?? "")).toEqual(["one", "two", "é"]);
  });

  it("resizes in order with the bytes around it", async () => {
    const { mirror } = setup();
    await live(mirror);
    mirror.bytes(buf("before\r\n"));
    mirror.resize(resize(30, 8));
    mirror.bytes(buf("after\r\n"));
    const snap = await mirror.snapshot();
    expect(snap).toMatchObject({ cols: 30, rows: 8 });
    expect(mirror.size()).toEqual({ cols: 30, rows: 8 });
  });

  it("announces a theme, an exit and a live resize in stream order with the output", async () => {
    const { mirror } = setup();
    const events: string[] = [];
    mirror.onOutput((o) => events.push(`bytes ${o.data.toString()}`));
    mirror.onResize(({ cols, rows }) => events.push(`resize ${cols}x${rows}`));
    mirror.onTheme((t) => events.push(`theme ${t.foreground ?? ""}`));
    mirror.onExit((code) => events.push(`exit ${code}`));
    mirror.resize(resize(30, 8));
    await live(mirror);
    mirror.bytes(buf("a"));
    mirror.resize(resize(40, 10));
    mirror.bytes(buf("b"));
    mirror.setTheme({ type: "theme", foreground: "ffffff" });
    mirror.childExited(3);
    expect(events).toEqual(["bytes a", "resize 40x10", "bytes b", "theme ffffff", "exit 3"]);
  });

  it("leaves a resize during a seed to the redraw that follows", async () => {
    const { mirror } = setup({ vtDelayMs: 30 });
    const sizes: string[] = [];
    mirror.onResize(({ cols, rows }) => sizes.push(`${cols}x${rows}`));
    let redraws = 0;
    mirror.onRedraw(() => (redraws += 1));
    mirror.open(resize());
    mirror.resize(resize(30, 8));
    await waitFor(() => mirror.getState() === "live", "the mirror to be live");
    expect(sizes).toEqual([]);
    expect(redraws).toBe(1);
    expect(await mirror.snapshot()).toMatchObject({ cols: 30, rows: 8 });
  });
});

describe("joining without a race", () => {
  it("gives a snapshot and then the bytes after it with no gap or overlap while output flows", async () => {
    const { mirror } = setup({ vt: "", text: "" });
    await live(mirror);
    const heard: Array<{ epoch: number; position: number; length: number }> = [];
    mirror.onOutput((o) => heard.push({ epoch: o.epoch, position: o.position, length: o.data.length }));
    const feeder = (async () => {
      for (let i = 0; i < 300; i += 1) {
        mirror.bytes(buf(`line ${i}\r\n`));
        if (i % 5 === 0) await tick();
      }
    })();
    await tick(2);
    const snap = await mirror.snapshot();
    await feeder;
    if (!snap) throw new Error("no snapshot");
    expect(snap.position).toBeGreaterThan(0);
    expect(snap.position).toBeLessThan(heard.reduce((n, h) => n + h.length, 0));
    const tail = mirror.since(snap.epoch, snap.position);
    if (!tail) throw new Error("no tail");
    const viewer = await restore(snap.data, tail);
    const final = await mirror.snapshot();
    expect(viewer).toEqual(await restore(final?.data ?? ""));
    expect(viewer.at(-1)).toBe("line 299");
    let next = 0;
    for (const h of heard) {
      expect(h.position).toBe(next);
      next += h.length;
    }
  });

  it("refuses a stale epoch, a position ahead of the output and one that fell out of the buffer", async () => {
    const { mirror } = setup({}, { recentOutputBytes: 20 });
    await live(mirror);
    const epoch = mirror.currentEpoch();
    expect(mirror.since(epoch, 0)).toEqual(Buffer.alloc(0));
    mirror.bytes(buf("0123456789"));
    mirror.bytes(buf("abcdefghij"));
    mirror.bytes(buf("KLMNOPQRST"));
    expect(mirror.since(epoch, 10)?.toString()).toBe("abcdefghijKLMNOPQRST");
    expect(mirror.since(epoch, 0)).toBeNull();
    expect(mirror.since(epoch, 31)).toBeNull();
    expect(mirror.since(epoch + 1, 10)).toBeNull();
    expect(mirror.since(epoch - 1, 10)).toBeNull();
  });

  it("returns the middle of a chunk", async () => {
    const { mirror } = setup();
    await live(mirror);
    const epoch = mirror.currentEpoch();
    mirror.bytes(buf("0123456789"));
    expect(mirror.since(epoch, 4)?.toString()).toBe("456789");
  });

  it("announces a redraw with the new epoch after every seed", async () => {
    const { mirror } = setup();
    const epochs: number[] = [];
    mirror.onRedraw((e) => epochs.push(e));
    await live(mirror);
    mirror.startOver();
    await live(mirror);
    expect(epochs).toHaveLength(2);
    expect(epochs[1]).toBeGreaterThan(epochs[0] ?? 0);
  });
});

describe("the quiet re-sync", () => {
  it("does nothing when the screens match, even for a screen that is not full", async () => {
    const { mirror, script } = setup();
    await live(mirror);
    await waitFor(() => script.textCalls === 1, "the check");
    await tick(80);
    expect(script.vtCalls).toBe(1);
    expect(script.textCalls).toBe(1);
  });

  it("redraws once when the screens differ, and not again for the same trigger", async () => {
    const { mirror, script } = setup({ text: "one\nDIFFERENT" });
    const epochs: number[] = [];
    mirror.onRedraw((e) => epochs.push(e));
    await live(mirror);
    await waitFor(() => script.vtCalls === 2 && epochs.length === 2, "one redraw");
    await waitFor(() => script.textCalls >= 2, "the verify read");
    await tick(120);
    expect(script.vtCalls).toBe(2);
    expect(script.textCalls).toBe(2);
    expect(mirror.getState()).toBe("live");
  });

  it("keeps the output that arrived during a failed redraw of a live mirror, and checks again after output", async () => {
    const { mirror, script } = setup({ text: "one\nDIFFERENT" });
    await live(mirror);
    const epoch = mirror.currentEpoch();
    const heard: MirrorOutput[] = [];
    mirror.onOutput((o) => heard.push(o));
    script.vtFail = true;
    script.vtDelayMs = 40;
    await waitFor(() => script.vtCalls === 2, "the redraw");
    mirror.bytes(buf("typed\r\n"));
    await waitFor(() => heard.length === 1, "the typed line after the failed redraw");
    expect(heard[0]).toMatchObject({ epoch, position: 0 });
    expect(heard[0]?.data.toString()).toBe("typed\r\n");
    expect(mirror.getState()).toBe("live");
    expect(mirror.since(epoch, 0)?.toString()).toBe("typed\r\n");
    expect(await restore((await mirror.snapshot())?.data ?? "")).toEqual(["one", "two", "typed"]);
    await waitFor(() => script.vtCalls === 3, "another redraw once that output went quiet");
    await tick(150);
    expect(script.vtCalls).toBe(3);
    script.vtFail = false;
    mirror.resumePendingWork();
    await waitFor(() => mirror.currentEpoch() > epoch, "a redraw after the control connection came back");
    expect(script.vtCalls).toBe(4);
  });

  it("checks again after a redraw that dropped output past the opening cap", async () => {
    const { mirror, script } = setup({ text: "one\nDIFFERENT" }, { openingBufferBytes: 16 });
    await live(mirror);
    script.vtDelayMs = 40;
    await waitFor(() => script.vtCalls === 2, "the redraw");
    mirror.bytes(buf("x".repeat(100)));
    await waitFor(() => script.vtCalls === 3, "another redraw, since output was dropped");
    await waitFor(() => script.textCalls >= 3, "the verify read after it");
    await tick(120);
    expect(script.vtCalls).toBe(3);
  });

  it("checks again after a resize", async () => {
    const { mirror, script } = setup();
    await live(mirror);
    await waitFor(() => script.textCalls === 1, "the first check");
    mirror.resize(resize(30, 6));
    await waitFor(() => script.textCalls === 2, "the check after the resize");
    expect(script.textCalls).toBe(2);
  });

  it("throws away a check that output interrupted, and checks again when it is quiet", async () => {
    const { mirror, script } = setup({ text: "one\nDIFFERENT", textDelayMs: 60 });
    await live(mirror);
    await waitFor(() => script.textCalls === 1, "the first check");
    mirror.bytes(buf("more\r\n"));
    await tick(75);
    expect(script.vtCalls).toBe(1);
    await waitFor(() => script.vtCalls === 2, "a redraw after the quiet check");
    expect(script.textCalls).toBeGreaterThanOrEqual(2);
  });

  it("waits for output that never stops, then checks when it stops", async () => {
    const { mirror, script } = setup();
    await live(mirror);
    await waitFor(() => script.textCalls === 1, "the first check");
    mirror.resize(resize(30, 6));
    for (let i = 0; i < 12; i += 1) {
      mirror.bytes(buf(`flood ${i}\r\n`));
      await tick(8);
    }
    expect(script.textCalls).toBe(1);
    await waitFor(() => script.textCalls === 2, "the check once the flood stopped");
  });
});

describe("past xterm's write limit", () => {
  it("drops what xterm refuses, logs once, and redraws from Rex when the output goes quiet", async () => {
    const logs: string[] = [];
    const { mirror, script } = setup({}, { logger: recordingLogger(logs) });
    await live(mirror);
    await waitFor(() => script.textCalls === 1, "the first check");
    const epoch = mirror.currentEpoch();
    let heard = 0;
    mirror.onOutput((o) => {
      heard += o.data.length;
    });
    const chunk = Buffer.alloc(65_536, 0x78);
    const sent = 1000 * chunk.length;
    expect(() => {
      for (let i = 0; i < 1000; i += 1) mirror.bytes(chunk);
    }).not.toThrow();
    expect(heard).toBeGreaterThan(0);
    expect(heard).toBeLessThan(sent);
    expect(mirror.since(epoch, heard - chunk.length)?.length).toBe(chunk.length);
    expect(mirror.since(epoch, heard + 1)).toBeNull();
    expect(logs.filter((line) => line.startsWith("warn"))).toHaveLength(1);
    expect(() => mirror.resize(resize(30, 6))).not.toThrow();
    const snapshot = mirror.snapshot();
    await waitFor(() => mirror.currentEpoch() > epoch, "a redraw once the output went quiet", 10_000);
    expect(script.vtCalls).toBe(2);
    expect(logs.some((line) => line.includes(String(sent - heard)))).toBe(true);
    expect(await snapshot).toMatchObject({ cols: 30, rows: 6, epoch: mirror.currentEpoch(), position: 0 });
    expect(logs.filter((line) => line.startsWith("error"))).toEqual([]);
  }, 20_000);
});

describe("counts a program sends", () => {
  const COLS = 80;
  const ROWS = 24;
  const SCREEN = Array.from({ length: ROWS }, (_, i) => `line ${i + 1}`);
  const SLOW_MS = 1000;

  async function liveScreen(): Promise<{ mirror: BlockMirror; script: Script }> {
    const made = setup({ vt: SCREEN.join("\r\n"), text: SCREEN.join("\n") });
    await live(made.mirror, resize(COLS, ROWS));
    await waitFor(() => made.script.textCalls === 1, "the first check");
    await made.mirror.snapshot();
    return made;
  }

  async function timed(mirror: BlockMirror, data: string): Promise<{ ms: number; shown: string[] }> {
    const started = performance.now();
    mirror.bytes(buf(data));
    const snap = await mirror.snapshot();
    const ms = performance.now() - started;
    return { ms, shown: await screenAt(COLS, ROWS, snap?.data ?? "") };
  }

  for (const final of ["S", "T", "L", "M"]) {
    it(`takes CSI ${final} with a count past the screen at once, with xterm's screen for any such count`, async () => {
      const { mirror } = await liveScreen();
      const { ms, shown } = await timed(mirror, `\x1b[5;20r\x1b[12H\x1b[3000000${final}x`);
      expect(ms).toBeLessThan(SLOW_MS);
      expect(shown).toEqual(await screenAt(COLS, ROWS, SCREEN.join("\r\n"), `\x1b[5;20r\x1b[12H\x1b[1000${final}x`));
    }, 30_000);
  }

  for (const [final, count] of [
    ["I", 2_147_483_647],
    ["Z", 100_000_000],
  ] as const) {
    it(`takes CSI ${final} with a count past the width at once, with xterm's screen for any such count`, async () => {
      const { mirror } = await liveScreen();
      const { ms, shown } = await timed(mirror, `\x1b[12;40H\x1b[${count}${final}#`);
      expect(ms).toBeLessThan(SLOW_MS);
      expect(shown).toEqual(await screenAt(COLS, ROWS, SCREEN.join("\r\n"), `\x1b[12;40H\x1b[1000${final}#`));
    }, 30_000);
  }

  it("refuses a repeat of a cell with a million combining marks, with nothing escaping, and checks with Rex", async () => {
    const { mirror, script } = await liveScreen();
    const data = buf(`\x1b[12He${"́".repeat(1_048_576)}\x1b[2147483647b`);
    let outcome = "not run";
    const caught = await escapedErrors(async () => {
      for (let at = 0; at < data.length; at += 65_536) mirror.bytes(data.subarray(at, at + 65_536));
      outcome = await Promise.race([
        mirror.snapshot().then((snap) => (snap ? "answered" : "no snapshot")),
        tick(5000).then(() => "stuck"),
      ]);
    }, 300);
    expect(caught).toEqual([]);
    expect(outcome).toBe("answered");
    await waitFor(() => script.textCalls >= 2, "a check against Rex's screen");
    await waitFor(() => script.vtCalls === 2, "a redraw, since the screens differ");
  }, 30_000);

  it("takes a repeat that fits the screen", async () => {
    const { mirror, script } = await liveScreen();
    const { shown } = await timed(mirror, "\x1b[12Hab\x1b[70b");
    expect(shown[11]).toBe(`ab${"b".repeat(70)}`);
    await tick(80);
    expect(script.textCalls).toBe(1);
  });
});

describe("errors at the boundaries", () => {
  it("logs a redraw that cannot be written and seeds again after output, with nothing escaping", async () => {
    const logs: string[] = [];
    const { mirror, script } = setup({ vt: undefined as unknown as string }, { logger: recordingLogger(logs) });
    const caught = await escapedErrors(async () => {
      mirror.open(resize());
      await waitFor(() => script.vtCalls === 1, "the first read");
    });
    expect(caught).toEqual([]);
    expect(logs.filter((line) => line.startsWith("error"))).toHaveLength(1);
    expect(mirror.getState()).toBe("opening");
    script.vt = "one\r\ntwo\r\n";
    mirror.bytes(buf("late\r\n"));
    await waitFor(() => mirror.getState() === "live", "a seed at the next quiet moment");
    expect(script.vtCalls).toBe(2);
  });

  it("logs a resize xterm refuses and redraws from Rex at the next quiet moment, with nothing escaping", async () => {
    const logs: string[] = [];
    const { mirror, script } = setup({}, { logger: recordingLogger(logs) });
    await live(mirror);
    await waitFor(() => script.textCalls === 1, "the first check");
    const epoch = mirror.currentEpoch();
    const caught = await escapedErrors(async () => {
      mirror.resize({ type: "resize", cols: 2.5, rows: 5 });
      await tick(5);
    });
    expect(caught).toEqual([]);
    expect(logs.filter((line) => line.startsWith("error"))).toHaveLength(1);
    mirror.resize(resize(30, 6));
    await waitFor(() => mirror.currentEpoch() > epoch, "a redraw at the next quiet moment");
    expect(script.vtCalls).toBe(2);
    expect(await mirror.snapshot()).toMatchObject({ cols: 30, rows: 6 });
  });

  it("logs a screen text that cannot be compared and checks again at the next trigger", async () => {
    const logs: string[] = [];
    const { mirror, script } = setup({ text: undefined as unknown as string }, { logger: recordingLogger(logs) });
    const caught = await escapedErrors(async () => {
      await live(mirror);
      await waitFor(() => script.textCalls === 1, "the check");
    });
    expect(caught).toEqual([]);
    expect(logs.filter((line) => line.startsWith("error"))).toHaveLength(1);
    script.text = "one\ntwo";
    mirror.resize(resize(30, 6));
    await waitFor(() => script.textCalls === 2, "a check after the next resize");
  });
});
