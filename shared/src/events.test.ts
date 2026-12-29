import { describe, expect, it } from "vitest";
import { z } from "zod";
import { eventsServerMessageSchema, type FeedSession, type SessionWindow } from "./events.js";

const session = (windows: SessionWindow[]): FeedSession => ({
  id: "s1",
  label: "work",
  focusedTitle: "vim",
  state: "idle",
  kind: null,
  msg: null,
  progress: null,
  app: null,
  unseen: false,
  updatedAt: null,
  reporting: [],
  windows,
});

const single = (n: number, active: boolean): SessionWindow => ({
  id: `w${n}`,
  label: `Window ${n}`,
  title: "",
  active,
  focusedBlockId: `b${n}`,
  layout: { type: "block", blockId: `b${n}` },
});

const splitInThree: SessionWindow = {
  id: "w4",
  label: "build",
  title: "vim",
  active: true,
  focusedBlockId: "b6",
  layout: {
    type: "split",
    direction: "horizontal",
    ratio: 0.6,
    before: { type: "block", blockId: "b5" },
    after: {
      type: "split",
      direction: "vertical",
      ratio: 0.25,
      before: { type: "block", blockId: "b6" },
      after: { type: "block", blockId: "b7" },
    },
  },
};

const cases: Array<[string, SessionWindow[]]> = [
  ["no window", []],
  ["three windows", [single(1, false), single(2, true), single(3, false)]],
  ["a window split in three", [splitInThree]],
  ["a window with no block", [{ ...single(1, true), focusedBlockId: null, layout: null }]],
];

describe("a session's windows in the feed", () => {
  it.each(cases)("come through whole for a session with %s", (_name, windows) => {
    const message = { type: "sessions", sessions: [session(windows)] };
    expect(eventsServerMessageSchema.parse(message)).toEqual(message);
    const change = { type: "session", session: session(windows) };
    expect(eventsServerMessageSchema.parse(change)).toEqual(change);
  });

  it.each([
    ["a ratio over 1", { ...splitInThree.layout, ratio: 1.5 }],
    ["a direction the page can't draw", { ...splitInThree.layout, direction: "diagonal" }],
    ["a split with one side", { type: "split", direction: "vertical", ratio: 0.5, before: single(1, true).layout }],
  ])("are refused with %s", (_name, layout) => {
    const change = { type: "session", session: { ...session([]), windows: [{ ...splitInThree, layout }] } };
    expect(eventsServerMessageSchema.safeParse(change).success).toBe(false);
  });
});

/** The feed as a page built before the windows reads it, written out by hand: it must not follow the schema. */
const pageBeforeWindows = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rex"), state: z.enum(["connecting", "ready", "rex-down", "incompatible"]) }),
  z.object({
    type: z.literal("session"),
    session: z.object({
      id: z.string(),
      label: z.string(),
      focusedTitle: z.string(),
      state: z.enum(["blocked", "error", "working", "done", "idle"]),
      kind: z.enum(["permission", "question", "auth"]).nullable(),
      msg: z.string().nullable(),
      progress: z.number().int().min(0).max(100).nullable(),
      app: z.string().nullable(),
      unseen: z.boolean(),
      updatedAt: z.string().nullable(),
      reporting: z.array(z.string()),
    }),
  }),
]);

describe("a page older than the server", () => {
  it("reads a session as it did before the windows came", () => {
    const sent = eventsServerMessageSchema.parse({ type: "session", session: session([splitInThree]) });
    const { windows, ...before } = session([splitInThree]);
    expect(windows).toHaveLength(1);
    expect(pageBeforeWindows.parse(JSON.parse(JSON.stringify(sent)))).toEqual({ type: "session", session: before });
  });
});
