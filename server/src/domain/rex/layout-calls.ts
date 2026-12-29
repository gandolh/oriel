import { z } from "zod";
import type { RexClient } from "./client.js";
import { RexError } from "./errors.js";
import { sessionViewSchema, SHELL_FLAVOR, type SessionView } from "./types.js";

/** One shell, started in the folder when one is named and where Rex starts shells when none is. */
export function shellLayout(directory?: string): object {
  return { block: { flavor: SHELL_FLAVOR, ...(directory === undefined ? {} : { options: { cwd: directory } }) } };
}

const newWindowResultSchema = z.looseObject({ window_id: z.string(), block_ids: z.tuple([z.string()]) });
const newSplitResultSchema = z.looseObject({ block_ids: z.tuple([z.string()]) });

/** The code of the refusal to close a session's last window. Oriel's own: Rex closes it and keeps an empty session. */
export const LAST_WINDOW = "last_window";

function lastWindow(): RexError {
  return new RexError(LAST_WINDOW, "The session would be left without a window.", 409);
}

/**
 * The calls that change a session's windows and splits. In Rex the active window and the focused block belong to the
 * session and not to a client, so making a window or a block here leaves both where they are, and there is no call to
 * choose one: every other client of the session would follow.
 */
export class LayoutCalls {
  private readonly rex: Pick<RexClient, "call">;
  /** The last close under way in each session. */
  private readonly closing = new Map<string, Promise<void>>();

  constructor(rex: Pick<RexClient, "call">) {
    this.rex = rex;
  }

  async newWindow(
    sessionId: string,
    idempotencyKey: string,
    directory?: string,
  ): Promise<{ windowId: string; blockId: string }> {
    const answer = await this.rex.call("session.new_window", {
      session_id: sessionId,
      layout: shellLayout(directory),
      focus: false,
      idempotency_key: idempotencyKey,
    });
    const { window_id: windowId, block_ids: blockIds } = newWindowResultSchema.parse(answer);
    return { windowId, blockId: blockIds[0] };
  }

  async renameWindow(sessionId: string, windowId: string, label: string): Promise<void> {
    await this.rex.call("session.set_window_label", { session_id: sessionId, window_id: windowId, label });
  }

  /** Puts a new shell after the block: to its right (`horizontal`) or under it (`vertical`). */
  async split(
    sessionId: string,
    blockId: string,
    direction: "horizontal" | "vertical",
    idempotencyKey: string,
    directory?: string,
  ): Promise<{ blockId: string }> {
    const answer = await this.rex.call("session.new_split", {
      session_id: sessionId,
      anchor_id: blockId,
      direction,
      side: "after",
      layout: shellLayout(directory),
      focus: false,
      idempotency_key: idempotencyKey,
    });
    return { blockId: newSplitResultSchema.parse(answer).block_ids[0] };
  }

  closeWindow(sessionId: string, windowId: string): Promise<void> {
    return this.inTurn(sessionId, async () => {
      if ((await this.onlyWindow(sessionId))?.window_id === windowId) throw lastWindow();
      await this.rex.call("session.close_window", { session_id: sessionId, window_id: windowId });
    });
  }

  /** Closes a block, and its window with it when no other block is there. */
  closeBlock(sessionId: string, blockId: string): Promise<void> {
    return this.inTurn(sessionId, async () => {
      const layers = (await this.onlyWindow(sessionId))?.layers ?? [];
      const keepLast = layers.some((layer) => layer.blocks?.some((block) => block.block_id === blockId));
      try {
        await this.rex.call("block.close", {
          session_id: sessionId,
          block_id: blockId,
          ...(keepLast ? { keep_last: true } : {}),
        });
      } catch (err) {
        if (keepLast && err instanceof RexError && err.code === "bad_request") throw lastWindow();
        throw err;
      }
    });
  }

  /** The session's window when it has no other, as Rex has it now. */
  private async onlyWindow(sessionId: string): Promise<NonNullable<SessionView["windows"]>[number] | undefined> {
    const view = sessionViewSchema.parse(await this.rex.call("session.view", { session_id: sessionId }));
    return view.windows?.length === 1 ? view.windows[0] : undefined;
  }

  /** Runs a session's closes one after the other, so that two at once can't each take the other's window for the last. */
  private inTurn(sessionId: string, close: () => Promise<void>): Promise<void> {
    const turn = (this.closing.get(sessionId) ?? Promise.resolve()).then(close);
    const over: Promise<void> = turn
      .catch(() => undefined)
      .then(() => {
        if (this.closing.get(sessionId) === over) this.closing.delete(sessionId);
      });
    this.closing.set(sessionId, over);
    return turn;
  }
}
