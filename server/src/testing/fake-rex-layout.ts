import { FakeError, type FakeRex } from "./fake-rex.js";

type Layout = { block_id: string } | { split: { direction: string; ratio: number; before: Layout; after: Layout } };

interface FakeWindow {
  id: string;
  label: string;
  focused: string;
  layout: Layout;
}

type Payload = Record<string, unknown>;

const SHELL = "com.superlogical.terminal.shell";
const NO_SESSION = new FakeError("session_not_found", "no session has that id", 404);

function blocksOf(layout: Layout): string[] {
  return "block_id" in layout ? [layout.block_id] : [...blocksOf(layout.split.before), ...blocksOf(layout.split.after)];
}

function replace(layout: Layout, blockId: string, next: (leaf: Layout) => Layout | null): Layout | null {
  if ("block_id" in layout) return layout.block_id === blockId ? next(layout) : layout;
  const before = replace(layout.split.before, blockId, next);
  const after = replace(layout.split.after, blockId, next);
  if (!before || !after) return before ?? after;
  return { split: { ...layout.split, before, after } };
}

function draw(layout: Layout): string {
  if ("block_id" in layout) return layout.block_id;
  const { direction, before, after } = layout.split;
  return `(${draw(before)} ${direction === "vertical" ? "/" : "|"} ${draw(after)})`;
}

/**
 * One session's windows and splits in a fake Rex, changed by the calls that change them in the real one. As in Rex 1.0.1,
 * the active window and each window's focused block are the session's, so a choice shows for every client.
 */
export class FakeLayout {
  private readonly sessionId: string;
  private readonly fake: FakeRex;
  private readonly made = new Map<string, unknown>();
  private readonly starts = new Map<string, string | undefined>();
  private windows: FakeWindow[];
  private active: string;
  private revision = 1;
  private count = 1;

  /** The session starts with one window, `w1`, labelled "main" and holding the block `b1`. */
  constructor(fake: FakeRex, sessionId: string) {
    this.fake = fake;
    this.sessionId = sessionId;
    this.windows = [{ id: "w1", label: "main", focused: "b1", layout: { block_id: "b1" } }];
    this.active = "w1";
    this.on("session.view", () => this.view());
    this.on("session.new_window", (payload) => this.newWindow(payload));
    this.on("session.close_window", ({ window_id: id }) => this.closeWindow(String(id)));
    this.on("session.set_window_label", (payload) => this.rename(payload));
    this.on("session.new_split", (payload) => this.newSplit(payload));
    this.on("block.close", (payload) => this.closeBlock(payload));
  }

  view(): unknown {
    return {
      revision: this.revision,
      session_id: this.sessionId,
      label: "work",
      ...(this.windows.length > 0 ? { active_window_id: this.active } : {}),
      windows: this.windows.map(({ id, label, focused, layout }) => ({
        window_id: id,
        label,
        focused_block_id: focused,
        layers: [
          {
            layer_id: `l-${id}`,
            kind: "tiled",
            bounds: [0, 0, 1, 1],
            layout,
            blocks: blocksOf(layout).map((block_id) => ({ block_id })),
          },
        ],
      })),
    };
  }

  /** The windows in order, each as `label[layout]>focused block`, a star before the active one. */
  draw(): string {
    return this.windows
      .map((w) => `${w.id === this.active ? "*" : ""}${w.label}[${draw(w.layout)}]>${w.focused}`)
      .join(" ");
  }

  /** The folder a block's shell was asked to start in, undefined when none was named. */
  startOf(blockId: string): string | undefined {
    return this.starts.get(blockId);
  }

  private on(method: string, handler: (payload: Payload) => unknown): void {
    this.fake.on(method, (payload) => {
      const body = payload as Payload;
      return body["session_id"] === this.sessionId ? handler(body) : NO_SESSION;
    });
  }

  private changed(): { revision: number } {
    this.revision += 1;
    this.fake
      .latest()
      .pushSessionEvent(this.sessionId, { type: "session_view_changed", payload: { revision: this.revision } });
    return { revision: this.revision };
  }

  private once(payload: Payload, make: (blockId: string) => unknown): unknown {
    const key = String(payload["idempotency_key"]);
    const earlier = this.made.get(key);
    if (earlier) return earlier;
    const block = (payload["layout"] as { block?: { flavor?: string; options?: { cwd?: string } } } | undefined)?.block;
    if (block?.flavor !== SHELL) return new FakeError("not_found", "no creator provides that flavor", 404);
    this.count += 1;
    this.starts.set(`b${this.count}`, block.options?.cwd);
    const answer = make(`b${this.count}`);
    if (!(answer instanceof FakeError)) this.made.set(key, answer);
    return answer;
  }

  private newWindow(payload: Payload): unknown {
    return this.once(payload, (blockId) => {
      const id = `w${this.count}`;
      this.windows.push({ id, label: `Window ${id}`, focused: blockId, layout: { block_id: blockId } });
      if (payload["focus"] !== false || this.windows.length === 1) this.active = id;
      return { window_id: id, block_ids: [blockId], ...this.changed() };
    });
  }

  private closeWindow(id: string): unknown {
    const index = this.windows.findIndex((w) => w.id === id);
    if (index === -1) return new FakeError("not_found", `no window ${id}`, 404);
    this.windows = this.windows.filter((w) => w.id !== id);
    if (this.active === id) this.active = (this.windows[index] ?? this.windows.at(-1))?.id ?? "";
    return this.changed();
  }

  private rename(payload: Payload): unknown {
    const window = this.windows.find((w) => w.id === payload["window_id"]);
    if (!window) return new FakeError("not_found", "no such window", 404);
    window.label = String(payload["label"] ?? "") || `Window ${window.id}`;
    return this.changed();
  }

  private newSplit(payload: Payload): unknown {
    const anchor = String(payload["anchor_id"]);
    const window = this.windows.find((w) => blocksOf(w.layout).includes(anchor));
    if (!window) return new FakeError("not_found", `no block ${anchor} in a window`, 404);
    return this.once(payload, (blockId) => {
      const made: Layout = { block_id: blockId };
      const direction = String(payload["direction"]);
      const layout = replace(window.layout, anchor, (leaf) => {
        const [before, after] = payload["side"] === "after" ? [leaf, made] : [made, leaf];
        return { split: { direction, ratio: 0.5, before, after } };
      });
      if (layout) window.layout = layout;
      if (payload["focus"] === true) {
        window.focused = blockId;
        this.active = window.id;
      }
      return { anchor_id: anchor, block_ids: [blockId], split_ids: ["split"], ...this.changed() };
    });
  }

  private closeBlock(payload: Payload): unknown {
    const blockId = String(payload["block_id"]);
    const window = this.windows.find((w) => blocksOf(w.layout).includes(blockId));
    if (!window) return new FakeError("not_found", `no block ${blockId}`, 404);
    const layout = replace(window.layout, blockId, () => null);
    if (!layout) {
      if (payload["keep_last"] === true) {
        return new FakeError("bad_request", `cannot close the last block in window ${window.id}`, 400);
      }
      this.closeWindow(window.id);
      return { block_id: blockId, revision: this.revision };
    }
    window.layout = layout;
    if (window.focused === blockId) window.focused = blocksOf(layout)[0] ?? "";
    return { block_id: blockId, ...this.changed() };
  }
}
