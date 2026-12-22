import type { GhosttyTerminal } from "./ghostty/binding.js";
import { PictureStore, type Placement } from "./ghostty/picture-store.js";

const ESC = 0x1b;
const APC = Buffer.from("\x1b_");
/** A command's keys come before its data and take a few dozen bytes; what is past this is never read. */
const KEYS_MAX_LENGTH = 512;
/** Base64 characters in one piece of a picture, the most the protocol allows. */
const PIECE_LENGTH = 4096;
const IDS_CHECKED_AT = 1000;
/** Each step copies its bytes into the wasm again from where the last one stopped, so a step takes a few pieces. */
const STEP_LENGTH = 16 * 1024;

/** What a chunk of output did to the pictures. */
export interface PictureNews {
  /** The terminal took no picture where its program sent one or asked for one, so its rows may be Rex's no more. */
  refused: boolean;
  /** A picture moved the cursor past itself, which a viewer that draws none doesn't do. */
  movedCursor: boolean;
}

type Keys = Map<string, string>;

/** A Kitty graphics command's keys, from what follows its `ESC _`; null for any other APC string. */
function keysOf(text: string): Keys | null {
  const printable = /^G([ -~]*)/.exec(text)?.[1];
  if (printable === undefined) return null;
  const [keys = ""] = printable.split(";", 1);
  return new Map(keys.split(",").map((pair) => [pair.slice(0, 1), pair.slice(2)]));
}

/** The pictures of one terminal: it writes every program byte into it, and writes the pictures out with the text. */
export class Pictures {
  private readonly terminal: GhosttyTerminal;
  private readonly store: PictureStore;
  private readonly ids: Set<number>;
  private checkIdsAt = IDS_CHECKED_AT;
  /** What an APC string holds so far, while the output is inside one. */
  private open: string | null = null;
  private lastByte = 0;
  /** The first command of a picture that is arriving in pieces. */
  private arriving: Keys | null = null;
  private held: boolean;

  /** `ids` are the pictures the terminal is known to hold: the library lists only those that are shown. */
  constructor(terminal: GhosttyTerminal, ids: Iterable<number> = []) {
    this.terminal = terminal;
    this.store = new PictureStore(terminal);
    this.ids = new Set(ids);
    this.held = this.ids.size > 0;
    const unfinished = terminal.continuation();
    if (unfinished?.indexOf(APC) === 0) this.open = unfinished.toString("latin1", APC.length, KEYS_MAX_LENGTH);
  }

  knownIds(): Iterable<number> {
    return this.ids;
  }

  /** Whether the terminal has ever held a picture; one that hasn't costs its snapshots nothing. */
  hasHeldAny(): boolean {
    return this.held;
  }

  isArriving(): boolean {
    return this.arriving !== null;
  }

  write(data: Buffer): PictureNews {
    const news: PictureNews = { refused: false, movedCursor: false };
    const splitStart = this.lastByte === ESC && data[0] === APC[1];
    if (this.open === null && !splitStart && !data.includes(APC)) this.terminal.write(data);
    else for (let at = 0; at < data.length;) at += this.step(data.subarray(at, at + STEP_LENGTH), news);
    this.lastByte = data.at(-1) ?? this.lastByte;
    return news;
  }

  /**
   * The active screen and its history as VT, with the pictures: each one's pixels, then the text with each place
   * written right after the line it is on, while a viewer can still reach that row. A place in the history has no
   * other way in, since a cursor never goes there.
   */
  formatVt(): Buffer {
    const { terminal } = this;
    const placements = this.held ? this.store.placements() : [];
    const pictures = new Set([...this.ids, ...placements.map((placement) => placement.imageId)]);
    const sent = [...pictures].map((id) => this.transmit(id)).filter((commands) => commands !== "");
    if (sent.length === 0) return terminal.formatVt();
    const { before, after } = terminal.formatFrame();
    const parts = [before, Buffer.from(sent.join(""), "latin1")];
    const byLine = new Map<number, string>();
    const named = new Set<string>();
    for (const found of placements) {
      // A program's own number and Ghostty's for an unnumbered place can be the same: the second goes unnumbered.
      const name = `${found.imageId}/${found.placementId}`;
      const placement = named.has(name) ? { ...found, placementId: 0 } : found;
      named.add(name);
      if (!placement.at) {
        parts.push(Buffer.from(place(placement, "U=1"), "latin1"));
        continue;
      }
      const { row, col } = placement.at;
      const end = terminal.lineEnd(row);
      // A line longer than the screen has already pushed the row into the history, out of the cursor's reach.
      if (end - row >= terminal.rows()) continue;
      const [up, down] = end > row ? [`\x1b[${end - row}A`, `\x1b[${end - row}B`] : ["", ""];
      const shown = `${up}\x1b[${col + 1}G${place(placement, "C=1")}${down}`;
      byLine.set(end, (byLine.get(end) ?? "") + shown);
    }
    const total = terminal.totalRows();
    let from = 0;
    for (const [end, shown] of [...byLine].sort(([a], [b]) => a - b)) {
      parts.push(terminal.formatRows(from, end), Buffer.from(shown, "latin1"));
      from = end + 1;
      if (from < total) parts.push(Buffer.from("\r\n"));
    }
    if (from < total) parts.push(terminal.formatRows(from, total - 1));
    parts.push(after);
    return Buffer.concat(parts);
  }

  /** Writes up to where an APC string starts or ends, and returns how many bytes that took. */
  private step(data: Buffer, news: PictureNews): number {
    if (this.open === null) {
      const taken = this.terminal.writeUntilApc("APC_START", data);
      if (taken !== null) this.open = "";
      return taken ?? data.length;
    }
    const generation = this.store.generation();
    const taken = this.terminal.writeUntilApc("APC_END", data);
    this.open += data.toString("latin1", 0, Math.min(taken ?? data.length, KEYS_MAX_LENGTH - this.open.length));
    if (taken === null) return data.length;
    const keys = keysOf(this.open);
    this.open = null;
    if (keys) this.command(keys, this.store.generation() !== generation, news);
    return taken;
  }

  /** Follows a command the terminal has just run; `changed` says whether that changed its pictures. */
  private command(keys: Keys, changed: boolean, news: PictureNews): void {
    const action = keys.get("a") ?? "t";
    if (action === "d") this.arriving = null;
    if (action === "p") this.settle(keys, changed, news);
    if (action !== "t" && action !== "T" && action !== "f") return;
    // The terminal reads no files, so it refuses every picture sent as a path, a frame of an animation included.
    const direct = (keys.get("t") ?? "d") === "d";
    const first = (direct ? this.arriving : null) ?? keys;
    if (direct && keys.get("m") === "1") {
      this.arriving = first;
      return;
    }
    this.arriving = null;
    // A frame moves no rows, and only the one on show is kept.
    if (first.get("a") === "f") return;
    // A picture that fails takes the one it was to replace with it, which changes the pictures too.
    const id = Number(first.get("i") ?? 0);
    const taken = direct && changed && (id === 0 || this.store.has(id));
    if (taken) this.remember(id, first.has("I"));
    this.settle(first, taken, news);
  }

  private settle(keys: Keys, taken: boolean, news: PictureNews): void {
    // The first piece may have come before Rex's snapshot: the ones after it name nothing, so they count as shown.
    const action = keys.get("a") ?? (keys.has("i") ? "t" : "T");
    if (!taken) news.refused = true;
    else if (action !== "t" && keys.get("C") !== "1") news.movedCursor = true;
  }

  private remember(id: number, numbered: boolean): void {
    this.held = true;
    if (id > 0) this.ids.add(id);
    // One sent with a number (I=) takes the lowest id that is free, from 1.
    if (numbered) for (let next = 1; this.store.has(next); next += 1) this.ids.add(next);
    if (this.ids.size < this.checkIdsAt) return;
    for (const known of this.ids) if (!this.store.has(known)) this.ids.delete(known);
    this.checkIdsAt = Math.max(IDS_CHECKED_AT, this.ids.size * 2);
  }

  /** The commands that send a picture's pixels as they are kept, in pieces; empty when the screen has no such one. */
  private transmit(id: number): string {
    const picture = this.store.read(id);
    if (!picture) return "";
    const { width, height, bytesPerPixel } = picture;
    const data = picture.pixels.toString("base64");
    const commands: string[] = [];
    for (let at = 0; at < data.length; at += PIECE_LENGTH) {
      const more = at + PIECE_LENGTH < data.length ? 1 : 0;
      const keys = at === 0 ? `a=t,q=2,i=${id},f=${bytesPerPixel * 8},s=${width},v=${height},m=${more}` : `m=${more}`;
      commands.push(`\x1b_G${keys};${data.slice(at, at + PIECE_LENGTH)}\x1b\\`);
    }
    return commands.join("");
  }
}

/** The command that shows a sent picture. A place its program didn't number keeps Ghostty's own number for it. */
function place(placement: Placement, how: "C=1" | "U=1"): string {
  const numbers = {
    i: placement.imageId,
    p: placement.placementId,
    X: placement.xOffset,
    Y: placement.yOffset,
    x: placement.sourceX,
    y: placement.sourceY,
    w: placement.sourceWidth,
    h: placement.sourceHeight,
    c: placement.columns,
    r: placement.rows,
    z: placement.z,
  };
  const keys = Object.entries(numbers).filter(([, value]) => value !== 0);
  return `\x1b_Ga=p,q=2,${how},${keys.map(([key, value]) => `${key}=${value}`).join(",")}\x1b\\`;
}
