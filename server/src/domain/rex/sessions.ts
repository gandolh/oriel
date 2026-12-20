import { backoffDelayMs, retryWithBackoff, type Backoff } from "../../lib/backoff.js";
import { errorMessage } from "../../lib/errors.js";
import type { RexClient } from "./client.js";
import { RexDisconnected, RexError } from "./errors.js";
import {
  attachResultSchema,
  bootstrapResultSchema,
  listResultSchema,
  sessionSummarySchema,
  sessionViewSchema,
  type RexEvent,
  type RexLogger,
  type SessionSummary,
  type SessionView,
  silentLogger,
} from "./types.js";

type Listener<T> = (value: T) => void;

const everything = (): boolean => true;
const forSession = (sessionId: string) => (event: RexEvent) => event.sessionId === sessionId;
const LIST_EVENTS = new Set(["session_created", "session_destroyed", "session_moved", "session_label_changed"]);
const listEvents = (event: RexEvent): boolean => LIST_EVENTS.has(event.type);

interface Unread {
  list: boolean;
  views: Set<string>;
}

/**
 * Rex's sessions and the views of the attached ones. Every session is attached, read only: attaching takes no
 * ownership and sends no size, and it is what lets the server read a session's blocks.
 */
export class SessionModel {
  private list: SessionSummary[] = [];
  private readonly views = new Map<string, SessionView>();
  private readonly attached = new Set<string>();
  private readonly attaching = new Set<string>();
  private readonly refreshing = new Map<string, { again: boolean; wait: AbortController }>();
  private readonly listListeners = new Set<Listener<SessionSummary[]>>();
  private readonly viewListeners = new Set<Listener<{ sessionId: string; view: SessionView | null }>>();
  private generation = 0;
  private retries = new AbortController();
  private readonly listRefresh: { current: AbortController | null } = { current: null };
  private readonly log: RexLogger;
  private readonly backoff: Backoff;

  private readonly client: RexClient;

  constructor(client: RexClient, logger: RexLogger = silentLogger, options: { backoff?: Backoff } = {}) {
    this.client = client;
    this.log = logger;
    this.backoff = options.backoff ?? backoffDelayMs;
    client.onEvent((event) => this.onEvent(event));
    client.onState((status) => {
      if (status.state !== "ready") this.endRetries();
    });
    client.onReset(({ resumed }) => {
      this.endRetries();
      void this.reload(resumed);
    });
  }

  private endRetries(): void {
    this.retries.abort();
    this.retries = new AbortController();
    this.listRefresh.current = null;
  }

  sessions(): SessionSummary[] {
    return [...this.list];
  }

  view(sessionId: string): SessionView | undefined {
    return this.views.get(sessionId);
  }

  isAttached(sessionId: string): boolean {
    return this.attached.has(sessionId);
  }

  onSessionsChanged(listener: Listener<SessionSummary[]>): () => void {
    this.listListeners.add(listener);
    return () => this.listListeners.delete(listener);
  }

  onViewChanged(listener: Listener<{ sessionId: string; view: SessionView | null }>): () => void {
    this.viewListeners.add(listener);
    return () => this.viewListeners.delete(listener);
  }

  async attach(sessionId: string): Promise<SessionView> {
    await this.client.call(
      "session.attach",
      { session_id: sessionId },
      {
        stateRead: {
          covers: forSession(sessionId),
          apply: (payload) => {
            this.attached.add(sessionId);
            this.setView(sessionId, attachResultSchema.parse(payload).view);
          },
        },
      },
    );
    const view = this.views.get(sessionId);
    if (!view) throw new RexError("not_found", "The attached session has no view.", 404);
    return view;
  }

  private async reload(resumed: boolean): Promise<void> {
    this.generation += 1;
    const generation = this.generation;
    const unread: Unread = { list: true, views: new Set() };
    try {
      await retryWithBackoff(() => (resumed ? this.reread(generation, unread) : this.bootstrap(generation)), {
        signal: this.retries.signal,
        backoff: this.backoff,
        retryable: (err) => !(err instanceof RexDisconnected),
        onFailure: (err) => this.log.error(`reading Rex's state failed, trying again: ${errorMessage(err)}`),
      });
    } catch (err) {
      if (!(err instanceof RexDisconnected)) throw err;
      this.log.debug("the connection dropped while reading state; the next reset reads it again");
    }
  }

  private async bootstrap(generation: number): Promise<void> {
    const ids = [...this.attached];
    await this.client.call(
      "session.bootstrap",
      { event_scope: "all", attach_session_ids: ids },
      {
        stateRead: {
          covers: everything,
          apply: (payload) => {
            if (generation !== this.generation) return;
            const result = bootstrapResultSchema.parse(payload);
            this.setList(result.attach_all.sessions ?? []);
            const present = new Set<string>();
            for (const { session, view } of result.attached_sessions ?? []) {
              present.add(session.session_id);
              this.setView(session.session_id, view, true);
            }
            for (const id of ids) if (!present.has(id)) this.forget(id);
          },
        },
      },
    );
  }

  private async reread(generation: number, unread: Unread): Promise<void> {
    if (unread.list) {
      await this.client.call("session.list", undefined, {
        stateRead: {
          covers: everything,
          apply: (payload) => {
            if (generation === this.generation) this.setList(listResultSchema.parse(payload).sessions ?? []);
          },
        },
      });
      unread.list = false;
      unread.views = new Set(this.attached);
    }
    const known = new Set(this.list.map((s) => s.session_id));
    const ids = [...unread.views].filter((id) => this.attached.has(id));
    unread.views.clear();
    let firstError: unknown;
    for (const id of ids) {
      if (!known.has(id)) {
        this.forget(id);
        continue;
      }
      try {
        await this.readView(id, generation, true);
      } catch (err) {
        if (err instanceof RexDisconnected) throw err;
        if (unread.views.size === 0) firstError = err;
        unread.views.add(id);
      }
    }
    if (unread.views.size > 0) throw firstError;
  }

  private async readView(sessionId: string, generation = this.generation, force = false): Promise<void> {
    try {
      await this.client.call(
        "session.view",
        { session_id: sessionId },
        {
          stateRead: {
            covers: forSession(sessionId),
            apply: (payload) => {
              if (generation === this.generation) this.setView(sessionId, sessionViewSchema.parse(payload), force);
            },
          },
        },
      );
    } catch (err) {
      if (err instanceof RexError && (err.code === "session_not_found" || err.code === "conflict")) {
        this.forget(sessionId);
        return;
      }
      throw err;
    }
  }

  private onEvent(event: RexEvent): void {
    const payload =
      typeof event.payload === "object" && event.payload !== null ? (event.payload as Record<string, unknown>) : {};
    switch (event.type) {
      case "session_created": {
        const parsed = sessionSummarySchema.safeParse(payload["session"]);
        if (parsed.success) this.upsert(parsed.data);
        break;
      }
      case "session_destroyed": {
        const id = event.sessionId ?? (typeof payload["session_id"] === "string" ? payload["session_id"] : null);
        if (id) this.remove(id);
        break;
      }
      case "session_moved":
        this.refreshList();
        break;
      case "session_label_changed":
        if (event.sessionId && typeof payload["label"] === "string") {
          this.upsert({ session_id: event.sessionId, label: payload["label"] });
        }
        break;
      case "session_view_changed": {
        const revision = payload["revision"];
        const id = event.sessionId;
        if (!id || typeof revision !== "number" || !this.attached.has(id)) break;
        if (revision > (this.views.get(id)?.revision ?? -1)) this.scheduleRead(id);
        break;
      }
      default:
        break;
    }
  }

  private refreshList(): void {
    this.listRefresh.current?.abort();
    const own = new AbortController();
    this.listRefresh.current = own;
    const signal = AbortSignal.any([this.retries.signal, own.signal]);
    void retryWithBackoff(
      () =>
        this.client.call("session.list", undefined, {
          stateRead: { covers: listEvents, apply: (p) => this.setList(listResultSchema.parse(p).sessions ?? []) },
        }),
      this.retryOptions(signal, "the session list"),
    ).catch((err: unknown) => this.logRefreshFailure("the session list", err));
  }

  private retryOptions(signal: AbortSignal, what: string) {
    return {
      signal,
      backoff: this.backoff,
      retryable: (err: unknown) => !(err instanceof RexDisconnected),
      onFailure: (err: unknown) => this.logRefreshFailure(what, err),
    };
  }

  private scheduleRead(sessionId: string): void {
    const running = this.refreshing.get(sessionId);
    if (running) {
      running.again = true;
      running.wait.abort();
      return;
    }
    const entry = { again: false, wait: new AbortController() };
    this.refreshing.set(sessionId, entry);
    void (async () => {
      try {
        do {
          entry.again = false;
          entry.wait = new AbortController();
          const signal = AbortSignal.any([this.retries.signal, entry.wait.signal]);
          await retryWithBackoff(() => this.readView(sessionId), this.retryOptions(signal, `the view of ${sessionId}`));
        } while (entry.again && !this.retries.signal.aborted);
      } catch (err) {
        this.logRefreshFailure(`the view of ${sessionId}`, err);
      } finally {
        this.refreshing.delete(sessionId);
      }
    })();
  }

  private logRefreshFailure(what: string, err: unknown): void {
    if (err instanceof RexDisconnected) return;
    this.log.error(`reading ${what} failed, trying again: ${errorMessage(err)}`);
  }

  private upsert(summary: SessionSummary): void {
    const index = this.list.findIndex((s) => s.session_id === summary.session_id);
    const next = [...this.list];
    if (index === -1) next.push(summary);
    else if (next[index]?.label === summary.label) return;
    else next[index] = summary;
    this.setList(next);
  }

  private remove(sessionId: string): void {
    this.forget(sessionId);
    this.setList(this.list.filter((s) => s.session_id !== sessionId));
  }

  private forget(sessionId: string): void {
    this.attached.delete(sessionId);
    if (this.views.delete(sessionId)) this.emitView(sessionId, null);
  }

  private setList(list: SessionSummary[]): void {
    this.list = list;
    for (const listener of [...this.listListeners]) listener([...list]);
    for (const { session_id: id } of list) this.attachInBackground(id);
  }

  /** Attaches a session no one asked for yet, trying again after a failure until the session or the client goes. */
  private attachInBackground(sessionId: string): void {
    if (this.attached.has(sessionId) || this.attaching.has(sessionId)) return;
    this.attaching.add(sessionId);
    const gone = (err: unknown): boolean =>
      err instanceof RexError && (err.code === "session_not_found" || err.code === "not_found");
    void retryWithBackoff(() => this.attach(sessionId), {
      ...this.retryOptions(this.retries.signal, `the session ${sessionId}`),
      retryable: (err: unknown) => !(err instanceof RexDisconnected) && !gone(err),
    })
      .catch((err: unknown) => {
        if (!gone(err)) this.logRefreshFailure(`the session ${sessionId}`, err);
      })
      .finally(() => this.attaching.delete(sessionId));
  }

  private setView(sessionId: string, view: SessionView, force = false): void {
    const kept = this.views.get(sessionId);
    if (!force && kept && view.revision <= kept.revision) return;
    this.views.set(sessionId, view);
    this.emitView(sessionId, view);
  }

  private emitView(sessionId: string, view: SessionView | null): void {
    for (const listener of [...this.viewListeners]) listener({ sessionId, view });
  }
}
