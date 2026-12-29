import type { SessionWindow, WindowLayout } from "@oriel/shared";
import { z } from "zod";
import type { SessionView } from "../rex/index.js";

type RexWindow = NonNullable<SessionView["windows"]>[number];

/** Rex's layout tree, read into the feed's. Rex asks for a direction Oriel doesn't know to be drawn as horizontal. */
const layoutSchema: z.ZodType<WindowLayout> = z.lazy(() =>
  z.union([
    z.looseObject({ block_id: z.string() }).transform(({ block_id: blockId }) => ({ type: "block" as const, blockId })),
    z
      .looseObject({
        split: z.looseObject({
          direction: z.string(),
          ratio: z.number(),
          before: layoutSchema,
          after: layoutSchema,
        }),
      })
      .transform(({ split }) => ({
        type: "split" as const,
        direction: split.direction === "vertical" ? ("vertical" as const) : ("horizontal" as const),
        ratio: Math.min(1, Math.max(0, split.ratio)),
        before: split.before,
        after: split.after,
      })),
  ]),
);

/** The tiled layer's layout; null when the layer is empty or Oriel can't read it. */
function tiledLayout(window: RexWindow): WindowLayout | null {
  const tiled = window.layers?.find((layer) => layer.kind === "tiled");
  return layoutSchema.safeParse(tiled?.layout).data ?? null;
}

/** A session's windows in Rex's order, as the feed carries them. `titleOf` gives a terminal block's title. */
export function sessionWindows(view: SessionView | undefined, titleOf: (blockId: string) => string): SessionWindow[] {
  return (view?.windows ?? []).flatMap((window) => {
    if (!window.window_id) return [];
    const focusedBlockId = window.focused_block_id ?? null;
    return [
      {
        id: window.window_id,
        label: window.label ?? "",
        title: focusedBlockId ? titleOf(focusedBlockId) : "",
        active: window.window_id === view?.active_window_id,
        focusedBlockId,
        layout: tiledLayout(window),
      },
    ];
  });
}
