import {
  PROGRAM_STATES,
  STATUS_APP_MAX,
  STATUS_MSG_MAX,
  STATUS_TITLE_MAX,
  WINDOW_TITLE_MAX,
  blockedKindSchema,
  type ProgramState,
  type SessionStatus,
  type SessionWindow,
} from "@oriel/shared";
import { z } from "zod";
import { backoffDelayMs, retryWithBackoff, type Backoff } from "../../lib/backoff.js";
import { errorMessage } from "../../lib/errors.js";
import {
  RexDisconnected,
  RexError,
  TERMINAL_CREATOR,
  silentLogger,
  type RexClient,
  type RexEvent,
  type RexLogger,
  type SessionModel,
  type SessionSummary,
  type SessionView,
} from "../rex/index.js";
import { sessionWindows } from "./session-windows.js";

type Listener<T> = (value: T) => void;

/** One status record as Oriel keeps it; Rex's `program_status` record, cut to what the page is sent. */
interface StatusRecord {
  state: ProgramState;
  kind: z.infer<typeof blockedKindSchema> | null;
  progress: number | null;
  app: string | null;
  msg: string | null;
  updatedAt: string;
}

interface BlockStatus {
  sessionId: string;
  /** Keyed by the record's id, "" for the root record. */
  records: Map<string, StatusRecord>;
  title: string;
}

/** What the session showed when it left working or blocked, kept until it works again or is seen. */
interface Finish {
  app: string | null;
  msg: string | null;
  at: string;
}

const LIVE: ReadonlySet<ProgramState> = new Set(["working", "blocked"]);
const STATUS_EVENTS = new Set(["program_status_changed", "program_status_removed"]);
const TITLE_EVENTS = new Set(["title_changed"]);

const rexRecordSchema = z.looseObject({
  state: z.string(),
  kind: z.string().optional(),
  progress: z.number().nullish(),
  app: z.string().optional(),
  effective_app: z.string().optional(),
  msg: z.string().optional(),
  updated_at: z.string(),
});
const statusReadSchema = z.looseObject({ records: z.array(rexRecordSchema.extend({ id: z.string().optional() })) });
const titleReadSchema = z.looseObject({ title: z.string() });
const blockEventSchema = z.looseObject({
  block_id: z.string(),
  creator_name: z.string().optional(),
  name: z.string(),
  payload: z.unknown().optional(),
});
const changedSchema = z.looseObject({ id: z.string(), record: rexRecordSchema });
const removedSchema = z.looseObject({ ids: z.array(z.string()) });

/** A program's text as plain text on one line, cut to `max` characters (code points, never half a pair). */
export function plainText(text: string, max: number): string {
  const line = text.replace(/\p{Cc}+/gu, " ");
  const chars = Array.from(line);
  return chars.length > max ? chars.slice(0, max).join("") : line;
}

function toRecord(raw: z.infer<typeof rexRecordSchema>): StatusRecord {
  const state = (PROGRAM_STATES as readonly string[]).includes(raw.state) ? (raw.state as ProgramState) : "idle";
  const kind = blockedKindSchema.safeParse(raw.kind);
  const progress = typeof raw.progress === "number" ? Math.min(100, Math.max(0, Math.round(raw.progress))) : null;
  const app = raw.effective_app ?? raw.app;
  return {
    state,
    kind: state === "blocked" && kind.success ? kind.data : null,
    progress: LIVE.has(state) ? progress : null,
    app: app ? plainText(app, STATUS_APP_MAX) : null,
    msg: raw.msg ? plainText(raw.msg, STATUS_MSG_MAX) : null,
    updatedAt: raw.updated_at,
  };
}

const urgency = (state: ProgramState): number => PROGRAM_STATES.indexOf(state);

/** The more urgent of two records; between equals, the later report. */
function moreUrgent(a: StatusRecord | null, b: StatusRecord | null): StatusRecord | null {
  if (!a || !b) return a ?? b;
  const order = urgency(a.state) - urgency(b.state);
  if (order !== 0) return order < 0 ? a : b;
  return a.updatedAt >= b.updatedAt ? a : b;
}

function terminalBlocks(view: SessionView): string[] {
  const ids: string[] = [];
  for (const window of view.windows ?? []) {
    for (const layer of window.layers ?? []) {
      for (const block of layer.blocks ?? []) {
        if (block.block_id && block.creator_name === TERMINAL_CREATOR) ids.push(block.block_id);
      }
    }
  }
  return ids;
}

function focusedBlock(view: SessionView | undefined): string | null {
  const windows = view?.windows ?? [];
  const active = windows.find((w) => w.window_id === view?.active_window_id) ?? windows[0];
  return active?.focused_block_id ?? null;
}

export interface StatusModelOptions {
  logger?: RexLogger;
  backoff?: Backoff;
  /** Oriel's clock, for a finish no record dates. */
  now?: () => Date;
}

/**
 * Each session's status, from what its programs report to Rex (OSC 7501) and its focused terminal's title. A
 * session shows its most urgent block, and a block its most urgent record: blocked, error, working, done, idle.
 * A session that leaves working or blocked shows done (or error) as unseen until a program works again or the
 * page says the owner has seen it. Its windows come beside it. Kept in memory only.
 */
export class StatusModel {
  private readonly client: Pick<RexClient, "call" | "onEvent" | "onReset">;
  private readonly sessions: Pick<SessionModel, "sessions" | "view" | "onSessionsChanged" | "onViewChanged">;
  private readonly log: RexLogger;
  private readonly backoff: Backoff;
  private readonly now: () => Date;
  private readonly blocks = new Map<string, BlockStatus>();
  private readonly reading = new Set<string>();
  private readonly finished = new Map<string, Finish>();
  private readonly previous = new Map<string, ProgramState>();
  private readonly published = new Map<string, string>();
  /** The app a session's records last named, for a finish whose records Rex has already removed. */
  private readonly lastApp = new Map<string, string>();
  private order: string[] = [];
  private generation = 0;
  private retries = new AbortController();
  private readonly listListeners = new Set<Listener<SessionStatus[]>>();
  private readonly sessionListeners = new Set<Listener<SessionStatus>>();
  private readonly windowListeners = new Set<Listener<string>>();

  constructor(
    client: Pick<RexClient, "call" | "onEvent" | "onReset">,
    sessions: Pick<SessionModel, "sessions" | "view" | "onSessionsChanged" | "onViewChanged">,
    options: StatusModelOptions = {},
  ) {
    this.client = client;
    this.sessions = sessions;
    this.log = options.logger ?? silentLogger;
    this.backoff = options.backoff ?? backoffDelayMs;
    this.now = options.now ?? (() => new Date());
    client.onEvent((event) => this.onEvent(event));
    client.onReset(() => this.readAgain());
    sessions.onSessionsChanged((list) => this.onList(list));
    sessions.onViewChanged(({ sessionId, view }) => this.onView(sessionId, view));
    this.onList(sessions.sessions());
  }

  list(): SessionStatus[] {
    return this.order.flatMap((id) => {
      const status = this.status(id);
      return status ? [status] : [];
    });
  }

  get(sessionId: string): SessionStatus | undefined {
    return this.status(sessionId) ?? undefined;
  }

  /** The owner has looked at the session: a finish stops showing as unseen. Undefined for an unknown session. */
  seen(sessionId: string): SessionStatus | undefined {
    if (this.finished.delete(sessionId)) this.publish(sessionId);
    return this.get(sessionId);
  }

  /** Stops the reads still waiting to try again. */
  close(): void {
    this.retries.abort();
    this.generation += 1;
  }

  onListChanged(listener: Listener<SessionStatus[]>): () => void {
    this.listListeners.add(listener);
    return () => this.listListeners.delete(listener);
  }

  onSessionChanged(listener: Listener<SessionStatus>): () => void {
    this.sessionListeners.add(listener);
    return () => this.sessionListeners.delete(listener);
  }

  /** The session's windows in Rex's order, with the titles of their focused terminals. */
  windows(sessionId: string): SessionWindow[] {
    return sessionWindows(this.sessions.view(sessionId), (blockId) => this.title(blockId));
  }

  /** Tells the id of a session whose view came again or one of whose terminals has a new title. */
  onWindowsChanged(listener: Listener<string>): () => void {
    this.windowListeners.add(listener);
    return () => this.windowListeners.delete(listener);
  }

  private tellWindows(sessionId: string): void {
    for (const listener of [...this.windowListeners]) this.notify(() => listener(sessionId));
  }

  private title(blockId: string): string {
    return this.blocks.get(blockId)?.title ?? "";
  }

  private setTitle(block: BlockStatus, text: string): void {
    const title = plainText(text, WINDOW_TITLE_MAX);
    if (title === block.title) return;
    block.title = title;
    this.publish(block.sessionId);
    this.tellWindows(block.sessionId);
  }

  private label(sessionId: string): SessionSummary | undefined {
    return this.sessions.sessions().find((s) => s.session_id === sessionId);
  }

  private status(sessionId: string): SessionStatus | null {
    const summary = this.label(sessionId);
    if (!summary) return null;
    const record = this.mostUrgent(sessionId);
    const finish = this.finished.get(sessionId);
    const focused = focusedBlock(this.sessions.view(sessionId));
    const base = {
      id: sessionId,
      label: summary.label,
      focusedTitle: focused ? plainText(this.title(focused), STATUS_TITLE_MAX) : "",
      reporting: this.reporting(sessionId),
    };
    if (finish) {
      return {
        ...base,
        state: record?.state === "error" ? "error" : "done",
        kind: null,
        msg: record ? record.msg : finish.msg,
        progress: null,
        app: record?.app ?? finish.app,
        unseen: true,
        updatedAt: record?.updatedAt ?? finish.at,
      };
    }
    return {
      ...base,
      state: record?.state ?? "idle",
      kind: record?.kind ?? null,
      msg: record?.msg ?? null,
      progress: record?.progress ?? null,
      app: record?.app ?? null,
      unseen: false,
      updatedAt: record?.updatedAt ?? null,
    };
  }

  private reporting(sessionId: string): string[] {
    const ids: string[] = [];
    for (const [blockId, block] of this.blocks) {
      if (block.sessionId === sessionId && block.records.size > 0) ids.push(blockId);
    }
    return ids;
  }

  private mostUrgent(sessionId: string): StatusRecord | null {
    let best: StatusRecord | null = null;
    for (const block of this.blocks.values()) {
      if (block.sessionId !== sessionId) continue;
      for (const record of block.records.values()) best = moreUrgent(best, record);
    }
    return best;
  }

  /** Notes a finish (leaving working or blocked) or a return to work, then tells listeners if the status moved. */
  private settle(sessionId: string): void {
    const record = this.mostUrgent(sessionId);
    const state = record?.state ?? "idle";
    const before = this.previous.get(sessionId);
    this.previous.set(sessionId, state);
    if (LIVE.has(state)) {
      this.finished.delete(sessionId);
    } else if (before !== undefined && LIVE.has(before)) {
      const kept = this.finished.get(sessionId);
      this.finished.set(sessionId, {
        app: record?.app ?? kept?.app ?? this.lastApp.get(sessionId) ?? null,
        msg: record?.msg ?? null,
        at: record?.updatedAt ?? this.now().toISOString(),
      });
    }
    if (record?.app) this.lastApp.set(sessionId, record.app);
    this.publish(sessionId);
  }

  private publish(sessionId: string): void {
    const status = this.status(sessionId);
    if (!status) return;
    const text = JSON.stringify(status);
    if (this.published.get(sessionId) === text) return;
    this.published.set(sessionId, text);
    for (const listener of [...this.sessionListeners]) this.notify(() => listener(status));
  }

  private notify(run: () => void): void {
    try {
      run();
    } catch (err) {
      this.log.error(`a session status listener failed: ${errorMessage(err)}`);
    }
  }

  private onList(list: SessionSummary[]): void {
    const ids = list.map((s) => s.session_id);
    const present = new Set(ids);
    for (const id of this.order) if (!present.has(id)) this.forgetSession(id);
    const moved = ids.length !== this.order.length || ids.some((id, i) => id !== this.order[i]);
    this.order = ids;
    if (!moved) {
      // A label change keeps the order: it goes out as that session's change.
      for (const id of ids) this.publish(id);
      return;
    }
    const all = this.list();
    for (const status of all) this.published.set(status.id, JSON.stringify(status));
    for (const listener of [...this.listListeners]) this.notify(() => listener(all));
  }

  private forgetSession(sessionId: string): void {
    for (const [blockId, block] of this.blocks) if (block.sessionId === sessionId) this.blocks.delete(blockId);
    this.finished.delete(sessionId);
    this.previous.delete(sessionId);
    this.published.delete(sessionId);
    this.lastApp.delete(sessionId);
  }

  private onView(sessionId: string, view: SessionView | null): void {
    if (view) {
      for (const blockId of terminalBlocks(view)) this.learn(sessionId, blockId);
      this.publish(sessionId);
    }
    this.tellWindows(sessionId);
  }

  /** A terminal block Oriel hasn't seen yet: its records and title are read once, then followed by events. */
  private learn(sessionId: string, blockId: string): BlockStatus {
    const known = this.blocks.get(blockId);
    if (known) {
      known.sessionId = sessionId;
      return known;
    }
    const block: BlockStatus = { sessionId, records: new Map(), title: "" };
    this.blocks.set(blockId, block);
    this.read(blockId);
    return block;
  }

  private readAgain(): void {
    this.retries.abort();
    this.retries = new AbortController();
    this.generation += 1;
    this.reading.clear();
    for (const blockId of this.blocks.keys()) this.read(blockId);
  }

  private read(blockId: string): void {
    if (this.reading.has(blockId)) return;
    this.reading.add(blockId);
    const generation = this.generation;
    const current = (): BlockStatus | undefined =>
      generation === this.generation ? this.blocks.get(blockId) : undefined;
    const gone = (err: unknown): boolean =>
      err instanceof RexError && (err.code === "not_found" || err.code === "session_not_found");
    const once = async (): Promise<void> => {
      const block = current();
      if (!block) return;
      const args = { session_id: block.sessionId, block_id: blockId };
      await this.client.call(`${TERMINAL_CREATOR}.program_status`, args, {
        stateRead: {
          covers: (event) => this.isBlockEvent(event, blockId, STATUS_EVENTS),
          apply: (payload) => {
            const target = current();
            if (!target) return;
            const { records } = statusReadSchema.parse(payload);
            target.records = new Map(records.map((r) => [r.id ?? "", toRecord(r)]));
            this.settle(target.sessionId);
          },
        },
      });
      await this.client.call(`${TERMINAL_CREATOR}.title`, args, {
        stateRead: {
          covers: (event) => this.isBlockEvent(event, blockId, TITLE_EVENTS),
          apply: (payload) => {
            const target = current();
            if (!target) return;
            this.setTitle(target, titleReadSchema.parse(payload).title);
          },
        },
      });
    };
    void retryWithBackoff(once, {
      signal: this.retries.signal,
      backoff: this.backoff,
      retryable: (err) => !(err instanceof RexDisconnected) && !gone(err),
      onFailure: (err) => this.log.error(`reading a block's status failed, trying again: ${errorMessage(err)}`),
    })
      .catch((err: unknown) => {
        if (err instanceof RexDisconnected) return;
        if (gone(err)) {
          this.dropBlock(blockId);
          return;
        }
        this.log.error(`reading a block's status failed: ${errorMessage(err)}`);
      })
      .finally(() => {
        if (generation === this.generation) this.reading.delete(blockId);
      });
  }

  private isBlockEvent(event: RexEvent, blockId: string, names: ReadonlySet<string>): boolean {
    if (event.type !== "block_event") return false;
    const parsed = blockEventSchema.safeParse(event.payload);
    return parsed.success && parsed.data.block_id === blockId && names.has(parsed.data.name);
  }

  private dropBlock(blockId: string): void {
    const block = this.blocks.get(blockId);
    if (!block) return;
    this.blocks.delete(blockId);
    this.settle(block.sessionId);
  }

  private onEvent(event: RexEvent): void {
    if (event.type === "block_closed" && event.sessionId) {
      const id = (event.payload as { block_id?: unknown } | null)?.block_id;
      if (typeof id === "string") this.dropBlock(id);
      return;
    }
    if (event.type !== "block_event" || !event.sessionId) return;
    const parsed = blockEventSchema.safeParse(event.payload);
    if (!parsed.success || parsed.data.creator_name !== TERMINAL_CREATOR) return;
    const { block_id: blockId, name, payload } = parsed.data;
    if (!STATUS_EVENTS.has(name) && !TITLE_EVENTS.has(name)) return;
    const block = this.learn(event.sessionId, blockId);
    if (name === "program_status_changed") {
      const changed = changedSchema.safeParse(payload);
      if (!changed.success) return;
      block.records.set(changed.data.id, toRecord(changed.data.record));
      this.settle(block.sessionId);
    } else if (name === "program_status_removed") {
      const removed = removedSchema.safeParse(payload);
      if (!removed.success) return;
      for (const id of removed.data.ids) block.records.delete(id);
      this.settle(block.sessionId);
    } else {
      const title = (payload as { title?: unknown } | null)?.title;
      if (typeof title !== "string") return;
      this.setTitle(block, title);
    }
  }
}
