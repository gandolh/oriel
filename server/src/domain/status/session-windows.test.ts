import { describe, expect, it } from "vitest";
import type { SessionView } from "../rex/index.js";
import { sessionWindows } from "./session-windows.js";

const block = (id: string) => ({ rect: [0, 0, 1, 1], block_id: id });
const layer = (kind: string, layout: unknown) => ({
  layer_id: `l-${kind}`,
  kind,
  bounds: [0, 0, 1, 1],
  layout,
  blocks: [],
});
const window = (id: string, layout: unknown, extra: Record<string, unknown> = {}) => ({
  window_id: id,
  label: `label ${id}`,
  layers: [layer("tiled", layout)],
  ...extra,
});
const view = (windows: SessionView["windows"], active?: string): SessionView => ({
  revision: 1,
  session_id: "s1",
  active_window_id: active,
  windows,
});
const titles = (blockId: string): string => ({ b1: "vim", b2: "top" })[blockId] ?? "";
const layoutOf = (layout: unknown) => sessionWindows(view([window("w1", layout)], "w1"), titles)[0]?.layout;

describe("a session's windows from Rex's view", () => {
  it("keeps Rex's order, and says each one's label, focused title and whether it is active", () => {
    const windows = [
      window("w3", block("b1"), { focused_block_id: "b1" }),
      window("w1", block("b2"), { focused_block_id: "b2" }),
      window("w2", null),
    ];
    expect(sessionWindows(view(windows, "w1"), titles)).toEqual([
      {
        id: "w3",
        label: "label w3",
        title: "vim",
        active: false,
        focusedBlockId: "b1",
        layout: { type: "block", blockId: "b1" },
      },
      {
        id: "w1",
        label: "label w1",
        title: "top",
        active: true,
        focusedBlockId: "b2",
        layout: { type: "block", blockId: "b2" },
      },
      { id: "w2", label: "label w2", title: "", active: false, focusedBlockId: null, layout: null },
    ]);
  });

  it("is empty for a session with no window, and for one Rex hasn't shown yet", () => {
    expect(sessionWindows(view(null), titles)).toEqual([]);
    expect(sessionWindows(undefined, titles)).toEqual([]);
  });

  it("carries the splits as a tree, with their direction and ratio", () => {
    const right = { split_id: "sp2", direction: "vertical", ratio: 0.25, before: block("b2"), after: block("b3") };
    const root = { split_id: "sp1", direction: "horizontal", ratio: 0.6, before: block("b1"), after: { split: right } };
    expect(layoutOf({ rect: [0, 0, 1, 1], split: root })).toEqual({
      type: "split",
      direction: "horizontal",
      ratio: 0.6,
      before: { type: "block", blockId: "b1" },
      after: {
        type: "split",
        direction: "vertical",
        ratio: 0.25,
        before: { type: "block", blockId: "b2" },
        after: { type: "block", blockId: "b3" },
      },
    });
  });

  it("draws an unknown direction side by side, as Rex asks, and keeps a ratio between 0 and 1", () => {
    const split = { split_id: "sp", direction: "diagonal", ratio: 1.2, before: block("b1"), after: block("b2") };
    expect(layoutOf({ rect: [], split })).toMatchObject({ direction: "horizontal", ratio: 1 });
    expect(layoutOf({ rect: [], split: { ...split, ratio: -0.1 } })).toMatchObject({ ratio: 0 });
  });

  it("gives no layout for one it can't read, and keeps the window", () => {
    const [window1] = sessionWindows(view([window("w1", { rect: [], tabs: ["b1"] })], "w1"), titles);
    expect(window1).toMatchObject({ id: "w1", active: true, layout: null });
  });

  it("names a focused block that floats above the layout, and leaves its layer out of the tree", () => {
    const floating = window("w1", null, {
      focused_block_id: "b2",
      layers: [layer("tiled", block("b1")), layer("floating", block("b2"))],
    });
    expect(sessionWindows(view([floating], "w1"), titles)).toMatchObject([
      { focusedBlockId: "b2", title: "top", layout: { type: "block", blockId: "b1" } },
    ]);
  });
});
