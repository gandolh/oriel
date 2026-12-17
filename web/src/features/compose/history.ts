const MAX_SENT = 100;

/**
 * The texts sent from this page, per session, newest last. Kept in this module's memory only, for as long as the
 * page is open: a box can hold a password typed for `sudo`, so nothing here is ever stored.
 */
const sentBySession = new Map<string, string[]>();

export function sentTexts(sessionId: string): readonly string[] {
  return sentBySession.get(sessionId) ?? [];
}

/** A sent text joins its session's history, unless it repeats the last one; the oldest goes past 100. */
export function remember(sessionId: string, text: string): void {
  const sent = sentBySession.get(sessionId) ?? [];
  if (sent.at(-1) !== text) sent.push(text);
  if (sent.length > MAX_SENT) sent.splice(0, sent.length - MAX_SENT);
  sentBySession.set(sessionId, sent);
}

/**
 * A walk through one session's sent texts, as a shell's Up and Down do: the first step back keeps what was being
 * written, and stepping forward past the newest gives it back.
 */
export class HistoryWalk {
  private readonly sessionId: string;
  /** How many steps back from the draft: 0 is the draft itself. */
  private steps = 0;
  private draft = "";

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  /** The text one step older, or null when there is none. */
  older(current: string): string | null {
    const sent = sentTexts(this.sessionId);
    if (this.steps >= sent.length) return null;
    if (this.steps === 0) this.draft = current;
    this.steps += 1;
    return sent[sent.length - this.steps] ?? null;
  }

  /** The text one step newer, the draft after the newest, or null when the walk is at the draft already. */
  newer(): string | null {
    if (this.steps === 0) return null;
    this.steps -= 1;
    const sent = sentTexts(this.sessionId);
    return this.steps === 0 ? this.draft : (sent[sent.length - this.steps] ?? null);
  }

  /** A send or an edit ends the walk: the next Up starts from the newest again. */
  restart(): void {
    this.steps = 0;
    this.draft = "";
  }
}

/** Whether the caret, with nothing selected, is on the text's first line (no line break before it). */
export function onFirstLine(value: string, start: number, end: number): boolean {
  return start === end && !value.slice(0, start).includes("\n");
}

/** Whether the caret, with nothing selected, is on the text's last line (no line break after it). */
export function onLastLine(value: string, start: number, end: number): boolean {
  return start === end && !value.slice(end).includes("\n");
}
