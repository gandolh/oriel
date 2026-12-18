/** A status record as Rex sends it; `updated_at` is filled in when left out. */
export interface FakeStatusRecord {
  state: string;
  kind?: string;
  progress?: number | null;
  app?: string;
  effective_app?: string;
  title?: string;
  msg?: string;
  updated_at?: string;
}

interface Terminal {
  records: Map<string, FakeStatusRecord & { updated_at: string }>;
  title: string;
}

type Push = (sessionId: string, event: { type: string; payload?: unknown }) => number;

/**
 * The fake Rex's terminal status: `program_status` and `title` read it, and each change pushes Rex's
 * `block_event` (`program_status_changed`, `program_status_removed`, `title_changed`) on the latest connection.
 */
export class FakeStatus {
  readonly reads: Array<{ method: "program_status" | "title"; blockId: string }> = [];
  private readonly terminals = new Map<string, Terminal>();
  private readonly push: Push;
  private clock = Date.parse("2026-12-18T10:00:00Z");

  constructor(push: Push) {
    this.push = push;
  }

  /** What `com.superlogical.terminal.program_status` answers. */
  readStatus(blockId: string): { records: Array<Record<string, unknown>> } {
    this.reads.push({ method: "program_status", blockId });
    const records = [...this.terminal(blockId).records].sort(([a], [b]) => a.localeCompare(b));
    return { records: records.map(([id, record]) => (id === "" ? { ...record } : { id, ...record })) };
  }

  /** What `com.superlogical.terminal.title` answers. */
  readTitle(blockId: string): { title: string } {
    this.reads.push({ method: "title", blockId });
    return { title: this.terminal(blockId).title };
  }

  /** Sets a record without an event, as if it was reported before Oriel connected. */
  seed(blockId: string, id: string, record: FakeStatusRecord): void {
    this.terminal(blockId).records.set(id, { ...record, updated_at: record.updated_at ?? this.tick() });
  }

  report(sessionId: string, blockId: string, id: string, record: FakeStatusRecord): number {
    const full = { ...record, updated_at: record.updated_at ?? this.tick() };
    this.terminal(blockId).records.set(id, full);
    const sent = id === "" ? { ...full } : { id, ...full };
    return this.blockEvent(sessionId, blockId, "program_status_changed", { id, record: sent, reason: "report" });
  }

  remove(sessionId: string, blockId: string, ids: string[], reason: string): number {
    for (const id of ids) this.terminal(blockId).records.delete(id);
    return this.blockEvent(sessionId, blockId, "program_status_removed", { ids, reason });
  }

  setTitle(sessionId: string, blockId: string, title: string): number {
    this.terminal(blockId).title = title;
    return this.blockEvent(sessionId, blockId, "title_changed", { title });
  }

  blockEvent(sessionId: string, blockId: string, name: string, payload: unknown): number {
    return this.push(sessionId, {
      type: "block_event",
      payload: { block_id: blockId, creator_name: "com.superlogical.terminal", name, payload },
    });
  }

  private terminal(blockId: string): Terminal {
    let terminal = this.terminals.get(blockId);
    if (!terminal) {
      terminal = { records: new Map(), title: "" };
      this.terminals.set(blockId, terminal);
    }
    return terminal;
  }

  private tick(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }
}
