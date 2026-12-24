import { VIEWER_CLOSE } from "@oriel/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  BlockMirror,
  type BlockHandle,
  type BlockStreamState,
  type MirrorSnapshot,
} from "../../domain/mirror/index.js";
import { BLOCK_CLOSED_REASON, RexCallNotSent, RexError, silentLogger } from "../../domain/rex/index.js";
import { FakeViewerSocket } from "../../testing/fake-viewer-socket.js";
import { rowsDrawnBy, snapshotOf, testGhostty } from "../../testing/ghostty.js";
import { waitFor } from "../../testing/waitFor.js";
import { ViewerHubs, type ViewerLimits } from "./hubs.js";

const SESSION = "session:1";
const BLOCK = "block:1";
const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** Lets every promise that can go on do so. */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

interface Rig {
  hubs: ViewerHubs;
  mirror: BlockMirror;
  acquires: number;
  releases: number;
  restarts: number;
  snapshots: MirrorSnapshot[];
  calls: Array<{ method: string; payload: unknown }>;
  warnings: string[];
  /** Set, Rex answers a call only when `answer` says so. */
  holding: boolean;
  /** Answers the oldest call held back, then lets what waited for it go on. */
  answer(): Promise<void>;
  setState(state: BlockStreamState): void;
  connect(): FakeViewerSocket;
}

let rigs: Rig[] = [];

afterEach(() => {
  for (const rig of rigs) {
    rig.hubs.close();
    rig.mirror.dispose();
  }
  rigs = [];
});

function rig(limits: Partial<ViewerLimits> = {}, fail?: { method: string; error: Error }): Rig {
  const mirror = new BlockMirror({
    ghostty: testGhostty(),
    quietMs: 60_000,
    format: { vt: async () => "one\r\ntwo\r\n" },
    restart: () => {
      result.restarts += 1;
    },
  });
  let state: BlockStreamState = { state: "opening" };
  const listeners = new Set<(state: BlockStreamState) => void>();
  const setState = (next: BlockStreamState): void => {
    state = next;
    for (const listener of [...listeners]) listener(next);
  };
  mirror.onState((m) =>
    setState(
      m === "live"
        ? { state: "live" }
        : m === "too_large"
          ? { state: "opening", tooLarge: mirror.size() }
          : { state: "opening" },
    ),
  );
  const snapshots: MirrorSnapshot[] = [];
  const snapshot = mirror.snapshot.bind(mirror);
  mirror.snapshot = () => {
    const taken = snapshot();
    if (taken) snapshots.push(taken);
    return taken;
  };
  const calls: Rig["calls"] = [];
  const held: Array<() => void> = [];
  const record = async (method: string, payload: unknown): Promise<unknown> => {
    calls.push({ method, payload });
    if (result.holding) await new Promise<void>((resolve) => held.push(resolve));
    else await tick(1);
    if (method === fail?.method) throw fail.error;
    return {};
  };
  const result: Rig = {
    mirror,
    snapshots,
    calls,
    acquires: 0,
    releases: 0,
    restarts: 0,
    warnings: [],
    holding: false,
    answer: async () => {
      const oldest = held.shift();
      if (!oldest) throw new Error("no call is held back");
      oldest();
      await settled();
    },
    setState,
    hubs: new ViewerHubs({
      limits,
      logger: { ...silentLogger, warn: (message) => result.warnings.push(message) },
      streams: {
        acquire: () => {
          result.acquires += 1;
          const handle: BlockHandle = {
            mirror,
            state: () => state,
            onState: (listener) => {
              listeners.add(listener);
              return () => listeners.delete(listener);
            },
            release: () => {
              result.releases += 1;
            },
          };
          return handle;
        },
      },
      rex: {
        call: (method, payload) => record(method, payload),
        callBlock: (session, block, method, args) =>
          record(`com.superlogical.terminal.${method}`, { session_id: session, block_id: block, args }),
      },
    }),
    connect: () => {
      const socket = new FakeViewerSocket();
      result.hubs.connect(socket, SESSION, BLOCK);
      return socket;
    },
  };
  rigs.push(result);
  return result;
}

async function live(r: Rig, text = "one\r\ntwo\r\n", cols = 20, rows = 5): Promise<void> {
  r.mirror.open({ type: "resize", cols, rows }, snapshotOf(text, cols, rows));
  await waitFor(() => r.mirror.getState() === "live", "the mirror to be live");
}

describe("joining", () => {
  it("acquires the block once for two viewers and releases it after the last leaves", async () => {
    const r = rig();
    const first = r.connect();
    const second = r.connect();
    expect(r.acquires).toBe(1);
    first.close(1000, "");
    await tick();
    expect(r.releases).toBe(0);
    second.close(1000, "");
    await tick();
    expect(r.releases).toBe(1);
    r.connect();
    expect(r.acquires).toBe(2);
  });

  it("sends the state, then a snapshot once live, then output, with one snapshot for viewers joining together", async () => {
    const r = rig();
    const a = r.connect();
    const b = r.connect();
    expect(a.messages()).toEqual([{ type: "state", state: "opening" }]);
    await live(r);
    await waitFor(() => b.ofType("snapshot").length === 1 && a.ofType("snapshot").length === 1, "snapshots");
    expect(r.snapshots).toHaveLength(1);
    expect(a.ofType("snapshot")[0]).toMatchObject({ cols: 20, rows: 5, theme: null, exitCode: null });
    expect(rowsDrawnBy(a.ofType("snapshot")[0]?.data ?? "", 20, 5)).toEqual(["one", "two"]);
    r.mirror.bytes(Buffer.from("three\r\n"));
    expect(a.bytesAfterLastSnapshot().toString()).toBe("three\r\n");
    expect(b.bytesAfterLastSnapshot().toString()).toBe("three\r\n");
  });

  it("gives a viewer joining under flowing output every byte after its snapshot, once", async () => {
    const r = rig();
    await live(r);
    const fed: Buffer[] = [];
    const feed = (n: number): void => {
      const chunk = Buffer.from(`line ${n}\r\n`);
      fed.push(chunk);
      r.mirror.bytes(chunk);
    };
    for (let n = 0; n < 20; n += 1) feed(n);
    const viewer = r.connect();
    for (let n = 20; n < 400; n += 1) {
      feed(n);
      if (n % 10 === 0) await tick();
    }
    await waitFor(() => viewer.ofType("snapshot").length === 1, "a snapshot");
    for (let n = 400; n < 420; n += 1) feed(n);
    const position = r.snapshots[0]?.position ?? -1;
    expect(position).toBeGreaterThan(0);
    expect(viewer.bytesAfterLastSnapshot().equals(Buffer.concat(fed).subarray(position))).toBe(true);
  });
});

describe("redraws, sizes, themes and exits", () => {
  it("re-snapshots every viewer after a redraw", async () => {
    const r = rig();
    const a = r.connect();
    const b = r.connect();
    await live(r);
    await waitFor(() => b.ofType("snapshot").length === 1, "first snapshots");
    r.mirror.startOver();
    r.mirror.open({ type: "resize", cols: 30, rows: 6 }, snapshotOf("again", 30, 6));
    await waitFor(() => a.ofType("snapshot").length === 2 && b.ofType("snapshot").length === 2, "new snapshots");
    expect(a.ofType("snapshot")[1]).toMatchObject({ cols: 30, rows: 6 });
    expect(a.ofType("snapshot")[1]?.epoch).toBeGreaterThan(a.ofType("snapshot")[0]?.epoch ?? 0);
  });

  it("sends a live resize in stream order and the theme and exit as they come", async () => {
    const r = rig();
    const a = r.connect();
    await live(r);
    await waitFor(() => a.ofType("snapshot").length === 1, "a snapshot");
    r.mirror.bytes(Buffer.from("x"));
    r.mirror.resize({ type: "resize", cols: 40, rows: 10 });
    r.mirror.bytes(Buffer.from("y"));
    r.mirror.setTheme({ type: "theme", foreground: "ffffff", scheme: "dark" });
    r.mirror.childExited(2);
    const tail = a.frames.slice(-5).map((f) => (typeof f === "string" ? JSON.parse(f).type : f.toString()));
    expect(tail).toEqual(["x", "resize", "y", "theme", "exited"]);
    expect(a.ofType("resize")[0]).toEqual({ type: "resize", cols: 40, rows: 10 });
    expect(a.ofType("theme")[0]?.theme).toEqual({
      foreground: "ffffff",
      background: null,
      cursor: null,
      palette: null,
      scheme: "dark",
    });
    expect(a.ofType("exited")[0]).toEqual({ type: "exited", code: 2 });
  });

  it("tells viewers the size of a cell in a snapshot and a resize, where it isn't Rex's own", async () => {
    const r = rig();
    const a = r.connect();
    await live(r);
    await waitFor(() => a.ofType("snapshot").length === 1, "a snapshot");
    expect(a.ofType("snapshot")[0]?.cell).toBeUndefined();
    r.mirror.resize({ type: "resize", cols: 40, rows: 10, cell_width_px: 10, cell_height_px: 21 });
    expect(a.ofType("resize")[0]?.cell).toEqual({ width: 10, height: 21 });
    const b = r.connect();
    await waitFor(() => b.ofType("snapshot").length === 1, "a snapshot for the second viewer");
    expect(b.ofType("snapshot")[0]?.cell).toEqual({ width: 10, height: 21 });
  });

  it("joins a viewer at once from one snapshot, and sends it later resizes as messages", async () => {
    const r = rig();
    await live(r);
    const viewer = r.connect();
    expect(viewer.ofType("snapshot")).toHaveLength(1);
    r.mirror.resize({ type: "resize", cols: 33, rows: 7 });
    expect(r.snapshots).toHaveLength(1);
    expect(viewer.ofType("snapshot")[0]).toMatchObject({ cols: 20, rows: 5 });
    expect(viewer.ofType("resize")).toEqual([{ type: "resize", cols: 33, rows: 7 }]);
  });

  it("sends an unfinished sequence after the snapshot, before the bytes that finish it", async () => {
    const r = rig();
    await live(r);
    r.mirror.bytes(Buffer.from("\x1b[3"));
    const viewer = r.connect();
    r.mirror.bytes(Buffer.from("1mX"));
    expect(viewer.bytesAfterLastSnapshot().toString()).toBe("\x1b[31mX");
    const snapshot = viewer.ofType("snapshot")[0];
    if (!snapshot) throw new Error("no snapshot");
    expect(rowsDrawnBy(Buffer.concat([Buffer.from(snapshot.data), viewer.bytesAfterLastSnapshot()]), 20, 5)).toEqual([
      "one",
      "two",
      "X",
    ]);
  });

  it("draws the primary screen and then the alternate one for a viewer while a full-screen program is up", async () => {
    const r = rig();
    await live(r, "shell 1\r\nshell 2\r\n\x1b[?1049h\x1b[Hvi screen");
    const viewer = r.connect();
    const snapshot = viewer.ofType("snapshot")[0];
    if (!snapshot) throw new Error("no snapshot");
    expect(rowsDrawnBy(snapshot.data, 20, 5)).toEqual(["vi screen"]);
    expect(rowsDrawnBy(`${snapshot.data}\x1b[?1049l`, 20, 5)).toEqual(["shell 1", "shell 2"]);
  });

  it("tells viewers a block is too large to show, with its size, and draws it again once it shrinks", async () => {
    const r = rig();
    const viewer = r.connect();
    await live(r);
    r.mirror.resize({ type: "resize", cols: 5000, rows: 5000 });
    expect(viewer.ofType("state").at(-1)).toEqual({
      type: "state",
      state: "opening",
      reason: "too_large",
      cols: 5000,
      rows: 5000,
    });
    r.mirror.resize({ type: "resize", cols: 80, rows: 24 });
    expect(r.restarts).toBe(1);
    expect(viewer.ofType("state").at(-1)).toEqual({ type: "state", state: "opening" });
    r.mirror.startOver();
    r.mirror.open({ type: "resize", cols: 80, rows: 24 }, snapshotOf("back", 80, 24));
    await waitFor(() => viewer.ofType("snapshot").length === 2, "a snapshot once kept again");
    expect(viewer.ofType("snapshot")[1]).toMatchObject({ cols: 80, rows: 24 });
  });
});

describe("slow viewers", () => {
  it("cuts off a viewer past its queue limit and redraws it once drained, while a fast one gets every byte", async () => {
    const r = rig({ queuedBytes: 2000 });
    const fast = r.connect();
    const slow = r.connect();
    await live(r);
    await waitFor(() => slow.ofType("snapshot").length === 1, "snapshots");
    slow.holding = true;
    const fed: Buffer[] = [];
    for (let n = 0; n < 200; n += 1) {
      const chunk = Buffer.from(`${"x".repeat(40)} ${n}\r\n`);
      fed.push(chunk);
      r.mirror.bytes(chunk);
      if (n % 10 === 0) await tick();
    }
    expect(fast.bytesAfterLastSnapshot().equals(Buffer.concat(fed))).toBe(true);
    const slowBytes = slow.bytesAfterLastSnapshot().length;
    expect(slowBytes).toBeGreaterThan(2000);
    expect(slowBytes).toBeLessThan(Buffer.concat(fed).length);
    slow.holding = false;
    slow.drain();
    await waitFor(() => slow.ofType("snapshot").length === 2, "a fresh snapshot for the slow viewer");
    const redrawn = slow.ofType("snapshot")[1];
    expect(redrawn && rowsDrawnBy(redrawn.data, 20, 5).at(-1)).toBe(" 199");
    r.mirror.bytes(Buffer.from("after\r\n"));
    expect(slow.bytesAfterLastSnapshot().toString()).toBe("after\r\n");
    expect(fast.ofType("snapshot")).toHaveLength(1);
  });
});

describe("typing", () => {
  it("forwards input, keys, pastes, focus and sizes to Rex in order, one at a time", async () => {
    const r = rig();
    const viewer = r.connect();
    const key = {
      key: "key_c",
      mods: "ctrl",
      consumed_mods: "",
      text: "",
      unshifted_codepoint: 99,
      composing: false,
      action: "press",
    };
    viewer.receive({ type: "input", data: "ls\r" });
    viewer.receive({ type: "key", key, prefix: ["ctrl+b"] });
    viewer.receive({ type: "paste", text: "echo hi\n" });
    viewer.receive({ type: "resize", cols: 100, rows: 30 });
    viewer.receive({ type: "resize", cols: 90, rows: 20, claim: true });
    viewer.receive({ type: "focus", action: "out" });
    await waitFor(() => r.calls.length === 7, "seven calls");
    const target = { session_id: SESSION, block_id: BLOCK };
    expect(r.calls).toEqual([
      { method: "com.superlogical.terminal.write", payload: { ...target, args: { data: "ls\r" } } },
      { method: "client.key", payload: { ...target, key, prefix: ["ctrl+b"] } },
      { method: "block.event", payload: { ...target, event: { type: "paste", payload: { text: "echo hi\n" } } } },
      { method: "com.superlogical.terminal.resize", payload: { ...target, args: { columns: 100, rows: 30 } } },
      { method: "session.own_block", payload: { session_id: SESSION, block_ids: [BLOCK], mode: "take" } },
      { method: "com.superlogical.terminal.resize", payload: { ...target, args: { columns: 90, rows: 20 } } },
      { method: "block.event", payload: { ...target, event: { type: "focus", payload: { action: "out" } } } },
    ]);
  });

  it("sends the mouse and the wheel to Rex as block events in Rex's shapes", async () => {
    const r = rig();
    const viewer = r.connect();
    viewer.receive({ type: "mouse", action: "press", button: "left", buttons: ["left"], x: 10, y: 2, mods: [] });
    viewer.receive({ type: "mouse", action: "motion", buttons: ["left", "right"], x: 12, y: 2, mods: ["alt"] });
    viewer.receive({ type: "mouse", action: "release", button: "left", buttons: [], x: 12, y: 3, mods: [] });
    viewer.receive({ type: "wheel", direction: "down", x: 3, y: 4, mods: ["alt", "ctrl", "shift"] });
    viewer.receive({ type: "wheel", direction: "up", x: 0, y: 0, mods: [] });
    await waitFor(() => r.calls.length === 5, "five calls");
    const target = { session_id: SESSION, block_id: BLOCK };
    const event = (type: string, payload: unknown) => ({
      method: "block.event",
      payload: { ...target, event: { type, payload } },
    });
    expect(r.calls).toEqual([
      event("mouse", { action: "press", button: "left", buttons: { left: true }, x: 10, y: 2, mods: "" }),
      event("mouse", {
        action: "motion",
        button: "unknown",
        buttons: { left: true, right: true },
        x: 12,
        y: 2,
        mods: "alt",
      }),
      event("mouse", { action: "release", button: "left", buttons: null, x: 12, y: 3, mods: "" }),
      event("wheel", { delta_x: 0, delta_y: 1, delta_mode: "line", x: 3, y: 4, mods: "shift+ctrl+alt" }),
      event("wheel", { delta_x: 0, delta_y: -1, delta_mode: "line", x: 0, y: 0, mods: "" }),
    ]);
  });

  it("keeps only the newest of the moves waiting, and drops moves past the bound without an error", async () => {
    const r = rig({ inputEntries: 2 });
    const viewer = r.connect();
    const move = (x: number) => ({ type: "mouse", action: "motion", buttons: ["left"], x, y: 0, mods: [] });
    viewer.receive({ type: "input", data: "a" });
    viewer.receive(move(1));
    viewer.receive(move(2));
    viewer.receive(move(3));
    viewer.receive({ type: "mouse", action: "release", button: "left", buttons: [], x: 3, y: 0, mods: [] });
    viewer.receive(move(4));
    viewer.receive({ type: "input", data: "b" });
    await waitFor(() => r.calls.length === 3, "three calls");
    await tick(10);
    const sent = r.calls.map((c) => {
      const payload = c.payload as { args?: { data: string }; event?: { payload: { action: string; x: number } } };
      return payload.args?.data ?? `${payload.event?.payload.action} ${payload.event?.payload.x}`;
    });
    expect(sent).toEqual(["a", "motion 3", "release 3"]);
    expect(viewer.ofType("error").map((e) => e.code)).toEqual(["busy"]);
  });

  it("answers busy past the queue's bound, counting what waits behind the call in flight", async () => {
    const r = rig({ inputEntries: 2 });
    const viewer = r.connect();
    for (let n = 0; n < 5; n += 1) viewer.receive({ type: "input", data: `${n}` });
    expect(viewer.ofType("error").map((e) => e.code)).toEqual(["busy", "busy"]);
    await waitFor(() => r.calls.length === 3, "the call in flight and the two queued");
    await tick(10);
    expect(r.calls.map((c) => (c.payload as { args: { data: string } }).args.data)).toEqual(["0", "1", "2"]);
    expect(viewer.closedWith).toBeNull();
  });

  it("answers a refused call with Rex's code and goes on with the next", async () => {
    const r = rig({}, { method: "client.key", error: new RexError("nope", "refused", 400) });
    const viewer = r.connect();
    const key = {
      key: "enter",
      mods: "",
      consumed_mods: "",
      text: "",
      unshifted_codepoint: 0,
      composing: false,
      action: "press",
    };
    viewer.receive({ type: "key", key });
    viewer.receive({ type: "input", data: "x" });
    await waitFor(() => r.calls.length === 2, "both calls");
    expect(viewer.ofType("error")).toEqual([{ type: "error", code: "nope", message: "refused" }]);
    expect(viewer.closedWith).toBeNull();
  });

  it("says when Rex is not connected, without retrying", async () => {
    const r = rig({}, { method: "com.superlogical.terminal.write", error: new RexCallNotSent() });
    const viewer = r.connect();
    viewer.receive({ type: "input", data: "x" });
    await waitFor(() => viewer.ofType("error").length === 1, "an error");
    expect(viewer.ofType("error")[0]?.code).toBe("rex_unavailable");
    await tick(10);
    expect(r.calls).toHaveLength(1);
  });

  it("closes a viewer that sends a message Oriel can't read with 1008", async () => {
    for (const bad of ["not json", { type: "input" }, { type: "focus" }]) {
      const r = rig();
      const viewer = r.connect();
      viewer.receive(bad);
      expect(viewer.closedWith?.code).toBe(VIEWER_CLOSE.unreadable);
    }
    const r = rig();
    const viewer = r.connect();
    viewer.receive("{}", true);
    expect(viewer.closedWith?.code).toBe(VIEWER_CLOSE.unreadable);
  });
});

describe("the focus of a page that goes away", () => {
  const FOCUS_IN = { type: "focus", action: "in" };
  const FOCUS_OUT = { type: "focus", action: "out" };

  function holdingRig(limits: Partial<ViewerLimits> = {}): Rig {
    const r = rig(limits);
    r.holding = true;
    return r;
  }

  /** What Rex was asked, in order: the text typed, and the focus said. */
  function asked(r: Rig): string[] {
    return r.calls.map(({ payload }) => {
      const { args, event } = payload as { args?: { data: string }; event?: { payload: { action: string } } };
      return args ? `text ${args.data}` : `focus ${event?.payload.action}`;
    });
  }

  async function leave(socket: FakeViewerSocket): Promise<void> {
    socket.close(1000, "");
    await settled();
  }

  it("is given back once when the only page closes", async () => {
    const r = holdingRig();
    const viewer = r.connect();
    viewer.receive(FOCUS_IN);
    await r.answer();
    await leave(viewer);
    expect(r.calls.slice(1)).toEqual([
      {
        method: "block.event",
        payload: { session_id: SESSION, block_id: BLOCK, event: { type: "focus", payload: { action: "out" } } },
      },
    ]);
    await r.answer();
    expect(asked(r)).toEqual(["focus in", "focus out"]);
    expect(r.releases).toBe(1);
  });

  it("is given back when a page without it stays", async () => {
    const r = holdingRig();
    const focused = r.connect();
    const other = r.connect();
    focused.receive(FOCUS_IN);
    await r.answer();
    await leave(focused);
    expect(asked(r)).toEqual(["focus in", "focus out"]);
    await r.answer();
    await leave(other);
    expect(asked(r)).toEqual(["focus in", "focus out"]);
  });

  it("stays while another page has it, and is given back when that one closes too", async () => {
    const r = holdingRig();
    const first = r.connect();
    const second = r.connect();
    first.receive(FOCUS_IN);
    second.receive(FOCUS_IN);
    await r.answer();
    await r.answer();
    await leave(first);
    expect(asked(r)).toEqual(["focus in", "focus in"]);
    await leave(second);
    expect(asked(r)).toEqual(["focus in", "focus in", "focus out"]);
  });

  it("isn't given back by a page that never had it, or that said it was gone", async () => {
    const r = holdingRig();
    const never = r.connect();
    const before = r.connect();
    before.receive(FOCUS_IN);
    before.receive(FOCUS_OUT);
    await r.answer();
    await r.answer();
    await leave(before);
    await leave(never);
    expect(asked(r)).toEqual(["focus in", "focus out"]);
  });

  it("is given back after the call under way, and the text that waits is dropped", async () => {
    const r = holdingRig();
    const viewer = r.connect();
    viewer.receive(FOCUS_IN);
    await r.answer();
    viewer.receive({ type: "input", data: "under way" });
    viewer.receive({ type: "input", data: "waiting" });
    await leave(viewer);
    expect(asked(r)).toEqual(["focus in", "text under way"]);
    await r.answer();
    expect(asked(r)).toEqual(["focus in", "text under way", "focus out"]);
    await r.answer();
    expect(asked(r)).toHaveLength(3);
  });

  it("is given back when the page said so itself and that still waited", async () => {
    const r = holdingRig();
    const viewer = r.connect();
    viewer.receive(FOCUS_IN);
    await r.answer();
    viewer.receive({ type: "input", data: "under way" });
    viewer.receive(FOCUS_OUT);
    await leave(viewer);
    await r.answer();
    await r.answer();
    expect(asked(r)).toEqual(["focus in", "text under way", "focus out"]);
  });

  it("is given back before the reloaded page takes it, however long the old page's call takes", async () => {
    const r = holdingRig();
    const old = r.connect();
    old.receive(FOCUS_IN);
    await r.answer();
    old.receive({ type: "input", data: "slow" });
    await leave(old);
    await leave(r.connect());
    const reloaded = r.connect();
    reloaded.receive(FOCUS_IN);
    reloaded.receive({ type: "input", data: "new" });
    await settled();
    expect(asked(r)).toEqual(["focus in", "text slow"]);
    for (let n = 0; n < 4; n += 1) await r.answer();
    expect(asked(r)).toEqual(["focus in", "text slow", "focus out", "focus in", "text new"]);
  });

  it("is given back past the queue's bound, without an error for the page that stays", async () => {
    const r = holdingRig({ inputEntries: 1 });
    const focused = r.connect();
    const typing = r.connect();
    focused.receive(FOCUS_IN);
    await r.answer();
    typing.receive({ type: "input", data: "one" });
    typing.receive({ type: "input", data: "two" });
    await leave(focused);
    await r.answer();
    await r.answer();
    expect(asked(r)).toEqual(["focus in", "text one", "text two", "focus out"]);
    expect(typing.ofType("error")).toEqual([]);
  });

  it("isn't given back when Rex never got it because the queue was full", async () => {
    const r = holdingRig({ inputEntries: 1 });
    const viewer = r.connect();
    viewer.receive({ type: "input", data: "one" });
    viewer.receive({ type: "input", data: "two" });
    viewer.receive(FOCUS_IN);
    expect(viewer.ofType("error").map((e) => e.code)).toEqual(["busy"]);
    await leave(viewer);
    await r.answer();
    expect(asked(r)).toEqual(["text one"]);
  });

  it("isn't given back when the block closes or Oriel shuts down", async () => {
    const ends = [(r: Rig) => r.setState({ state: "closed", reason: BLOCK_CLOSED_REASON }), (r: Rig) => r.hubs.close()];
    for (const end of ends) {
      const r = holdingRig();
      const focused = r.connect();
      r.connect();
      focused.receive(FOCUS_IN);
      await r.answer();
      focused.receive({ type: "input", data: "under way" });
      focused.receive(FOCUS_OUT);
      focused.receive(FOCUS_IN);
      end(r);
      await settled();
      await r.answer();
      expect(asked(r)).toEqual(["focus in", "text under way"]);
    }
  });

  it("is given back when the stream fails, since the block lives on", async () => {
    const r = holdingRig();
    r.connect().receive(FOCUS_IN);
    await r.answer();
    r.setState({ state: "closed", reason: "the data provider failed (1011)" });
    await settled();
    expect(asked(r)).toEqual(["focus in", "focus out"]);
  });

  it("leaves one line in the log when Rex refuses", async () => {
    const r = rig({}, { method: "block.event", error: new RexError("nope", "refused", 400) });
    const viewer = r.connect();
    viewer.receive(FOCUS_IN);
    await waitFor(() => viewer.ofType("error").length === 1, "the refused focus");
    expect(r.warnings).toEqual([]);
    viewer.close(1000, "");
    await waitFor(() => r.warnings.length > 0, "a line in the log");
    expect(r.warnings).toEqual([`Rex didn't take the focus "out" of a closed page (${BLOCK}): nope: refused`]);
    expect(viewer.ofType("error")).toHaveLength(1);
  });
});

describe("ends and limits", () => {
  it("closes every viewer with 4000 when the block closes, and with 4001 when the stream fails", async () => {
    const r = rig();
    const a = r.connect();
    r.setState({ state: "closed", reason: BLOCK_CLOSED_REASON });
    expect(a.closedWith).toEqual({ code: VIEWER_CLOSE.blockClosed, reason: BLOCK_CLOSED_REASON });
    expect(a.ofType("state").at(-1)).toEqual({ type: "state", state: "closed", reason: BLOCK_CLOSED_REASON });
    expect(r.releases).toBe(1);
    const b = r.connect();
    expect(r.acquires).toBe(2);
    r.setState({ state: "closed", reason: "the data provider failed (1011)" });
    expect(b.closedWith?.code).toBe(VIEWER_CLOSE.streamFailed);
  });

  it("refuses viewers past the per-block and total caps with 4002", () => {
    const r = rig({ perBlock: 2, total: 3 });
    r.connect();
    r.connect();
    expect(r.connect().closedWith?.code).toBe(VIEWER_CLOSE.tooManyViewers);
    const other = new FakeViewerSocket();
    r.hubs.connect(other, SESSION, "block:2");
    expect(other.closedWith).toBeNull();
    const fourth = new FakeViewerSocket();
    r.hubs.connect(fourth, SESSION, "block:3");
    expect(fourth.closedWith?.code).toBe(VIEWER_CLOSE.tooManyViewers);
  });

  it("closes every viewer with 1001 on shutdown and refuses new ones", () => {
    const r = rig();
    const a = r.connect();
    r.hubs.close();
    expect(a.closedWith?.code).toBe(VIEWER_CLOSE.shuttingDown);
    expect(r.connect().closedWith?.code).toBe(VIEWER_CLOSE.shuttingDown);
  });
});
