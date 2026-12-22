import { REX_CELL, type CellSize } from "@oriel/shared";
import type { IDisposable, Terminal } from "@xterm/xterm";
import { CommandFilter, letter, num, readCommand, type Keys, type PictureCommand } from "./picture-commands";
import { bytesOfBase64, readPixels, type Pixels } from "./picture-pixels";
import { placeholderRuns } from "./placeholders";

/** Decoded pictures each of the two screens keeps, as the server's copy does, so both drop the same ones. */
const STORE_BYTES = 16 * 1024 * 1024;
/** The longest piece of a picture the server's copy takes. */
const PIECE_MAX_LENGTH = 64 * 1024;
const NOWHERE = -Infinity;
const CANCEL = "\x18";
/** Where Ghostty starts to number the pictures their program gave no id. */
const FIRST_UNNAMED_ID = 2_147_483_647;

type Box = readonly [x: number, y: number, width: number, height: number];

/** A part of a picture on the visible screen: `from` in its own pixels, `to` and `clip` in cells. */
export interface Piece {
  picture: Pixels;
  from: Box;
  to: Box;
  /** The cells it may cover. */
  clip: Box;
  /** Whether placeholders show it: they are blanked first. */
  placeholders: boolean;
}

interface Picture extends Pixels {
  /** The program's own number for it (`I=`), or 0. */
  number: number;
  transient: boolean;
}

/** A picture arriving in pieces, with the keys of its first one. */
interface Upload {
  keys: Keys;
  parts: Array<Uint8Array<ArrayBuffer>>;
  length: number;
}

interface Place {
  pictureId: number;
  /** The program's own number for it (`p=`), or 0. */
  id: number;
  keys: Keys;
  /** The place it was put relative to: they go together. */
  parent: Place | null;
  /**
   * The line of the picture's last row, history included, so it lasts for as long as any of it can be reached. A
   * place that placeholder cells draw is on none, which is `NOWHERE`.
   */
  last: number;
  /** Rows from the picture's first to its last. */
  below: number;
  col: number;
  /** Rows cut off at its top and bottom, where a scroll took them past a margin. */
  cutTop: number;
  cutBottom: number;
  /** What keeps it in place. xterm.js's own markers go when their line is erased, and a picture stays. */
  watch: IDisposable[];
}

interface Size {
  x: number;
  y: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
}

type Named = Pick<Place, "pictureId" | "id">;

interface Screen {
  /** The oldest first. */
  pictures: Map<number, Picture>;
  places: Set<Place>;
  upload: Upload | null;
  nextUnnamedId: number;
}

interface LinesMoved {
  readonly index: number;
  readonly amount: number;
}

/** What xterm.js has but doesn't make public: its buffer, the line feed that keeps the column, and the scroll. */
interface Core {
  readonly buffer: {
    x: number;
    readonly y: number;
    readonly ybase: number;
    readonly scrollTop: number;
    readonly scrollBottom: number;
    readonly lines: {
      onTrim(listener: (amount: number) => void): IDisposable;
      onInsert(listener: (moved: LinesMoved) => void): IDisposable;
      onDelete(listener: (moved: LinesMoved) => void): IDisposable;
    };
  };
  readonly _inputHandler: { index(): boolean };
  readonly _bufferService: { scroll(...how: unknown[]): void };
}

const newScreen = (): Screen => ({
  pictures: new Map(),
  places: new Set(),
  upload: null,
  nextUnnamedId: FIRST_UNNAMED_ID,
});

function coreOf(term: Terminal): Core {
  const core = (term as unknown as { _core?: Partial<Core> })._core;
  if (!core?._inputHandler?.index || !core._bufferService?.scroll || !core.buffer?.lines.onTrim) {
    throw new Error("this xterm has no buffer to follow");
  }
  return core as Core;
}

/**
 * The Kitty pictures programs show, over xterm.js, which has none. Everything written to the terminal goes through
 * here: the commands are run where they stand in the text, and the cursor goes past a picture the way Ghostty moves
 * it, so the rows stay Rex's. What Ghostty refuses is refused here, and changes nothing.
 */
export class Pictures {
  private readonly term: Terminal;
  private readonly core: Core;
  private readonly filter = new CommandFilter();
  private readonly canvas: HTMLCanvasElement | null;
  private readonly normal = newScreen();
  private readonly alternate = newScreen();
  private cell = REX_CELL;
  private resizing = false;
  private disposed = false;

  constructor(term: Terminal) {
    this.term = term;
    this.core = coreOf(term);
    this.canvas = addCanvas(term);
    const { parser } = term;
    parser.registerDcsHandler({ final: "G" }, (text) => this.run(text));
    for (const id of [{ final: "J" }, { prefix: "?", final: "J" }]) {
      parser.registerCsiHandler(id, ([what]) => {
        if (what === 2) this.erased();
        return false;
      });
    }
    for (const [final, way] of Object.entries({ S: -1, T: 1 })) {
      parser.registerCsiHandler({ final }, ([lines]) => this.scrolled(way * (Number(lines) || 1)));
    }
    parser.registerEscHandler({ final: "M" }, () => {
      const { y, scrollTop } = this.core.buffer;
      return y === scrollTop && this.hasMargins() && this.scrolled(1);
    });
    this.followLineFeeds();
    parser.registerEscHandler({ final: "c" }, () => {
      this.clear();
      return false;
    });
    term.buffer.onBufferChange((buffer) => {
      if (buffer.type === "normal") this.empty(this.alternate);
    });
    term.onRender(() => this.paint());
  }

  write(data: Uint8Array): void {
    this.term.write(this.filter.bytes(data));
  }

  /** A fresh screen and what draws it, once everything written before it has been read. */
  restart(cols: number, rows: number, cell: CellSize | undefined, data: string): void {
    const text = this.filter.text(data);
    // xterm.js's reset doesn't end a command it has read only half of.
    this.term.write(CANCEL);
    this.next(() => {
      this.clear();
      this.term.reset();
      this.setSize(cols, rows, cell);
    });
    this.term.write(text);
  }

  resize(cols: number, rows: number, cell: CellSize | undefined): void {
    this.next(() => this.setSize(cols, rows, cell));
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
  }

  /** What the pictures cover of the visible screen, the lowest first. */
  pieces(): Piece[] {
    const { pictures, places } = this.screen();
    const pieces: Piece[] = [];
    for (const place of [...places].sort((a, b) => num(a.keys, "z") - num(b.keys, "z"))) {
      const picture = pictures.get(place.pictureId);
      if (!picture) continue;
      const from = sourceOf(picture, place.keys);
      const size = this.sizeOf(from, place.keys);
      const { cell } = this;
      const y = place.last - place.below - this.term.buffer.active.viewportY;
      if (y >= this.term.rows || y + size.rows <= 0 || from[2] * from[3] === 0) continue;
      const [width, height] = [size.width / cell.width, size.height / cell.height];
      const to = [place.col + size.x / cell.width, y + size.y / cell.height, width, height] as const;
      const clip = [0, y + place.cutTop, this.term.cols, size.rows - place.cutTop - place.cutBottom] as const;
      pieces.push({ picture, from, to, clip, placeholders: false });
    }
    this.addPlaceholderPieces(pieces);
    return pieces;
  }

  private addPlaceholderPieces(pieces: Piece[]): void {
    const { pictures, places } = this.screen();
    const virtual = [...places].filter((place) => place.last === NOWHERE);
    if (virtual.length === 0) return;
    const { active } = this.term.buffer;
    const cell = active.getNullCell();
    for (let y = 0; y < this.term.rows; y += 1) {
      const line = active.getLine(active.viewportY + y);
      for (const run of line ? placeholderRuns(line, cell) : []) {
        const picture = pictures.get(run.pictureId);
        const place = virtual.find(({ pictureId }) => pictureId === run.pictureId);
        if (!picture || !place) continue;
        // The whole picture as large as fits in its cells, in the middle of them, of which this run shows a part.
        const across = picture.width / this.cell.width;
        const down = picture.height / this.cell.height;
        const cols = num(place.keys, "c") || Math.ceil(across);
        const rows = num(place.keys, "r") || Math.ceil(down);
        const scale = Math.min(cols / across, rows / down);
        const [width, height] = [across * scale, down * scale];
        const left = run.col - run.pictureCol + (cols - width) / 2;
        const to = [left, y - run.pictureRow + (rows - height) / 2, width, height] as const;
        const from = [0, 0, picture.width, picture.height] as const;
        const clip = [run.col, y, run.length, 1] as const;
        pieces.push({ picture, from, to, clip, placeholders: true });
      }
    }
  }

  private paint(): void {
    const { canvas, term } = this;
    const screen = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !screen || !context) return;
    const pieces = this.pieces();
    // Setting the size clears the canvas, and with no width it takes no memory.
    canvas.width = pieces.length && Math.round(screen.clientWidth * devicePixelRatio);
    if (canvas.width === 0) return;
    canvas.height = Math.round(screen.clientHeight * devicePixelRatio);
    context.scale(canvas.width / term.cols, canvas.height / term.rows);
    context.imageSmoothingQuality = "high";
    context.fillStyle = term.options.theme?.background ?? "transparent";
    for (const { picture, from, to, clip, placeholders } of pieces) {
      context.save();
      context.beginPath();
      context.rect(...clip);
      context.clip();
      if (placeholders) context.fill();
      context.drawImage(picture.bitmap, ...from, ...to);
      context.restore();
    }
  }

  /** Runs once everything written so far has been read. */
  private next(run: () => void): void {
    this.term.write("", () => {
      if (!this.disposed) run();
    });
  }

  private setSize(cols: number, rows: number, cell: CellSize | undefined): void {
    this.cell = cell ?? REX_CELL;
    this.resizing = true;
    this.term.resize(cols, rows);
    this.resizing = false;
  }

  private screen(): Screen {
    return this.term.buffer.active.type === "alternate" ? this.alternate : this.normal;
  }

  private refresh(): void {
    this.term.refresh(0, this.term.rows - 1);
  }

  private run(text: string): boolean | Promise<boolean> {
    const command = readCommand(text);
    if (!command || command.data.length > PIECE_MAX_LENGTH) return true;
    const { keys } = command;
    const [id, number] = [num(keys, "i"), num(keys, "I")];
    if (id > 0 && number > 0) return true;
    switch (letter(keys, "a", "t")) {
      case "t":
      case "T":
      case "f": {
        const whole = this.receive(command);
        if (whole) return this.keep(whole).then(() => true);
        break;
      }
      case "p":
        this.show(id || this.newestNumbered(number), keys);
        break;
      case "d":
        this.abandonUpload();
        this.remove(keys);
        break;
    }
    this.refresh();
    return true;
  }

  /** Takes one piece of a picture, and returns the picture once it has the last one. */
  private receive({ keys, data }: PictureCommand): Upload | null {
    const screen = this.screen();
    if (letter(keys, "t", "d") !== "d") {
      this.abandonUpload();
      if (letter(keys, "a", "t") !== "f") this.removePicture(num(keys, "i"));
      return null;
    }
    const piece = bytesOfBase64(data);
    if (!piece) return null;
    const upload = screen.upload ?? { keys, parts: [], length: 0 };
    screen.upload = upload;
    upload.parts.push(piece);
    upload.length += piece.length;
    if (upload.length > STORE_BYTES) {
      this.abandonUpload();
      return null;
    }
    if (num(keys, "m") > 0) return null;
    screen.upload = null;
    // An animation shows its first frame, which is the picture itself.
    return letter(upload.keys, "a", "t") === "f" ? null : upload;
  }

  /** Decodes a picture, keeps it, and shows it if it was sent to be shown. xterm.js reads no further until then. */
  private async keep({ keys, parts }: Upload): Promise<void> {
    const pixels = await readPixels(keys, parts, STORE_BYTES);
    if (this.disposed) {
      pixels?.bitmap.close();
      return;
    }
    const screen = this.screen();
    this.removePicture(num(keys, "i"));
    if (pixels) {
      this.makeRoom(screen, pixels.bytes);
      const id = num(keys, "i") || freeId(screen, num(keys, "I") > 0);
      const transient = num(keys, "N") % 2 === 1;
      screen.pictures.set(id, { ...pixels, number: num(keys, "I"), transient });
      if (letter(keys, "a", "t") === "T") this.show(id, keys);
    }
    this.refresh();
  }

  /** Drops pictures until there is room: those shown nowhere first, then the oldest. */
  private makeRoom(screen: Screen, bytes: number): void {
    const rank = (id: number, picture: Picture): number => (isShown(screen, id) ? 2 : 0) + (picture.transient ? 0 : 1);
    const kept = [...screen.pictures].sort(([a, x], [b, y]) => rank(a, x) - rank(b, y));
    let free = STORE_BYTES - kept.reduce((sum, [, picture]) => sum + picture.bytes, 0);
    for (const [id, picture] of kept) {
      if (free >= bytes) return;
      free += picture.bytes;
      this.removePicture(id);
    }
  }

  private newestNumbered(number: number): number {
    const { pictures } = this.screen();
    return [...pictures].findLast(([, picture]) => number > 0 && picture.number === number)?.[0] ?? 0;
  }

  private show(pictureId: number, keys: Keys): void {
    const { pictures, places } = this.screen();
    const picture = pictures.get(pictureId);
    const virtual = num(keys, "U") > 0;
    const parentId = num(keys, "P");
    if (!picture || (virtual && parentId > 0)) return;
    const id = num(keys, "p");
    const same = [...places].find((place) => id > 0 && place.pictureId === pictureId && place.id === id);
    const place: Place = {
      pictureId,
      id,
      keys,
      parent: null,
      last: NOWHERE,
      below: 0,
      col: 0,
      cutTop: 0,
      cutBottom: 0,
      watch: [],
    };
    if (!virtual) {
      const { cols, rows } = this.sizeOf(sourceOf(picture, keys), keys);
      const { buffer } = this.core;
      place.col = Math.min(buffer.x, this.term.cols - 1);
      place.below = Math.max(rows, 1) - 1;
      let up = 0;
      if (parentId > 0) {
        const wanted = num(keys, "Q");
        const parent = [...places].find((at) => at.pictureId === parentId && (!wanted || at.id === wanted));
        if (!parent || parent.last === NOWHERE || parent === same) return;
        up = buffer.y - this.topRow(parent) - num(keys, "V");
        place.col = parent.col + num(keys, "H");
        place.parent = parent;
      } else if (num(keys, "C") !== 1) {
        up = this.passPicture(place.col + cols, place.below);
      }
      place.last = buffer.ybase + buffer.y - up + place.below;
      this.follow(places, place);
    }
    places.add(place);
    if (!same) return;
    const children = [...places].filter(({ parent }) => parent === same);
    this.drop(places, same);
    for (const child of children) this.show(child.pictureId, child.keys);
  }

  /**
   * Keeps a place on its line while lines come and go in the history, or are wrapped anew by a resize. A program that
   * puts lines in or takes them out moves no pictures: xterm.js deletes a line and then inserts one for that. It
   * inserts without deleting for a scroll over a margin at the bottom, and what is below that stays on its row.
   */
  private follow(places: Set<Place>, place: Place): void {
    const { lines } = this.core.buffer;
    let replacing = false;
    place.watch.push(
      lines.onTrim((amount) => {
        place.last -= amount;
        if (place.last < 0) this.drop(places, place);
      }),
      lines.onDelete(({ index, amount }) => {
        replacing = !this.resizing;
        if (this.resizing && place.last >= index) place.last = Math.max(place.last - amount, index - 1);
      }),
      lines.onInsert(({ index, amount }) => {
        if (!replacing && place.last >= index) place.last += amount;
        replacing = false;
      }),
    );
  }

  /**
   * Under a margin at the top a line feed moves the lines inside, and elsewhere they keep their place in the buffer.
   * xterm.js's scroll event doesn't tell a line feed from the wheel.
   */
  private followLineFeeds(): void {
    const service = this.core._bufferService;
    const scroll = service.scroll.bind(service);
    service.scroll = (...how) => {
      scroll(...how);
      if (this.core.buffer.scrollTop > 0) this.scrolled(-1);
    };
  }

  private hasMargins(): boolean {
    const { scrollTop, scrollBottom } = this.core.buffer;
    return scrollTop > 0 || scrollBottom < this.term.rows - 1;
  }

  /**
   * Moves pictures with a scroll of the lines under them, down for a positive number. Between margins that is only
   * those wholly inside, and the rows that pass a margin are cut off. Without margins Ghostty moves none downwards.
   */
  private scrolled(lines: number): false {
    const { places } = this.screen();
    const { ybase, scrollTop, scrollBottom } = this.core.buffer;
    const margins = this.hasMargins();
    const by = Math.max(-this.term.rows, Math.min(lines, this.term.rows));
    for (const place of places) {
      const bottom = place.last - place.cutBottom - ybase;
      const top = this.topRow(place) + place.cutTop;
      if (margins ? top < scrollTop || bottom > scrollBottom : by > 0 || bottom < 0) continue;
      place.last += by;
      place.cutTop += Math.max(scrollTop - top - by, 0);
      place.cutBottom += Math.max(bottom + by - scrollBottom, 0);
      if (place.cutTop + place.cutBottom > place.below) this.drop(places, place);
    }
    return false;
  }

  /**
   * Moves the cursor past a picture that starts on its row: down to the picture's last row, scrolling as a line feed
   * does, and to the column after it, or to the start of the next row when that is off the screen. A picture can
   * claim billions of rows, so the scrolling stops after a screenful. Returns how many rows up the picture now starts.
   */
  private passPicture(colAfter: number, below: number): number {
    const { buffer, _inputHandler: input } = this.core;
    const { y: from, scrollTop, scrollBottom } = buffer;
    const wraps = colAfter >= this.term.cols;
    const inRegion = from >= scrollTop && from <= scrollBottom;
    const most = (inRegion ? scrollBottom - from : 0) + this.term.rows;
    const moves = Math.min(below + (wraps ? 1 : 0), most);
    for (let i = 0; i < moves; i += 1) input.index();
    buffer.x = wraps ? 0 : colAfter;
    // A scrolling region moves only the pictures that are wholly inside it.
    return !this.hasMargins() || (inRegion && from + below <= scrollBottom) ? moves : buffer.y - from;
  }

  /** The row its picture starts on, from the top of the screen without its history. */
  private topRow({ last, below }: Place): number {
    return last - below - this.core.buffer.ybase;
  }

  /** The size a picture is shown at in Rex's pixels, its distance from the corner of its cell, and the cells it takes. */
  private sizeOf([, , fullWidth, fullHeight]: Box, keys: Keys): Size {
    const { cell } = this;
    const x = Math.min(num(keys, "X"), cell.width - 1);
    const y = Math.min(num(keys, "Y"), cell.height - 1);
    const [cols, rows] = [num(keys, "c"), num(keys, "r")];
    let [width, height] = [fullWidth, fullHeight];
    if (cols > 0) width = cols * cell.width - x;
    if (rows > 0) height = rows * cell.height - y;
    if (cols > 0 && rows === 0) height = fullWidth && Math.round((width * fullHeight) / fullWidth);
    if (rows > 0 && cols === 0) width = fullHeight && Math.round((height * fullWidth) / fullHeight);
    const taken = { cols: Math.ceil((width + x) / cell.width), rows: Math.ceil((height + y) / cell.height) };
    return { x, y, width, height, ...taken };
  }

  /** The delete command: `d=` says which places go, and a capital takes their pictures too where nothing else shows them. */
  private remove(keys: Keys): void {
    const { buffer } = this.core;
    const what = letter(keys, "d", "a");
    const kind = what.toLowerCase();
    const [x, y, z] = [num(keys, "x"), num(keys, "y"), num(keys, "z")];
    const pictureId = kind === "n" ? this.newestNumbered(num(keys, "I")) : num(keys, "i");
    const id = num(keys, "p");
    const inLayer = (place: Place): boolean => place.last !== NOWHERE && num(place.keys, "z") === z;
    const named = (place: Named): boolean =>
      kind === "r"
        ? place.pictureId >= x && place.pictureId <= y
        : place.pictureId === pictureId && (!id || place.id === id);
    const gone = {
      a: ({ last }: Place) => last >= buffer.ybase,
      c: (place: Place) => this.covers(place, Math.min(buffer.x, this.term.cols - 1), buffer.y),
      i: named,
      n: named,
      p: (place: Place) => this.covers(place, x - 1, y - 1),
      q: (place: Place) => inLayer(place) && this.covers(place, x - 1, y - 1),
      r: named,
      x: (place: Place) => this.covers(place, x - 1, null),
      y: (place: Place) => this.covers(place, null, y - 1),
      z: inLayer,
    }[kind];
    if (!gone) return;
    // Named by id, a picture goes even where nothing shows it.
    const unshown = [...this.screen().pictures.keys()].filter(
      (each) => gone === named && named({ pictureId: each, id: 0 }),
    );
    this.removePlaces(gone, what !== kind, unshown);
  }

  private removePlaces(gone: (place: Place) => boolean, withPictures: boolean, named: Iterable<number> = []): void {
    const screen = this.screen();
    const pictures = new Set(named);
    for (const place of screen.places) {
      if (!gone(place)) continue;
      this.drop(screen.places, place);
      pictures.add(place.pictureId);
    }
    if (withPictures) for (const id of pictures) if (!isShown(screen, id)) forget(screen, id);
  }

  /** Erasing the screen takes the pictures on it, and every picture that is then shown nowhere. */
  private erased(): void {
    this.removePlaces(({ last }) => last >= this.core.buffer.ybase, true, this.screen().pictures.keys());
  }

  /** Whether a place covers a cell of the screen; a null covers any. */
  private covers(place: Place, col: number | null, row: number | null): boolean {
    const picture = this.screen().pictures.get(place.pictureId);
    if (!picture || place.last === NOWHERE) return false;
    const { cols, rows } = this.sizeOf(sourceOf(picture, place.keys), place.keys);
    const within = (at: number | null, first: number, count: number): boolean =>
      at === null || (at >= first && at < first + count);
    return within(col, place.col, cols) && within(row, this.topRow(place), rows);
  }

  /** Every delete ends a picture that is still arriving, and the one it was to replace. */
  private abandonUpload(): void {
    const screen = this.screen();
    const { upload } = screen;
    screen.upload = null;
    if (upload && letter(upload.keys, "a", "t") !== "f") this.removePicture(num(upload.keys, "i"));
  }

  private removePicture(id: number): void {
    if (id > 0) this.removePlaces(({ pictureId }) => pictureId === id, true, [id]);
  }

  private drop(places: Set<Place>, place: Place): void {
    if (!places.delete(place)) return;
    for (const listener of place.watch) listener.dispose();
    for (const child of places) if (child.parent === place) this.drop(places, child);
  }

  private empty(screen: Screen): void {
    for (const place of screen.places) this.drop(screen.places, place);
    for (const id of screen.pictures.keys()) forget(screen, id);
    screen.upload = null;
  }

  private clear(): void {
    this.empty(this.normal);
    this.empty(this.alternate);
  }
}

/** The part of the picture that is shown, in its own pixels. */
function sourceOf(picture: Pixels, keys: Keys): Box {
  const x = Math.min(num(keys, "x"), picture.width);
  const y = Math.min(num(keys, "y"), picture.height);
  const width = Math.min(num(keys, "w") || picture.width, picture.width - x);
  return [x, y, width, Math.min(num(keys, "h") || picture.height, picture.height - y)];
}

function isShown(screen: Screen, id: number): boolean {
  return [...screen.places].some(({ pictureId }) => pictureId === id);
}

function forget(screen: Screen, id: number): void {
  screen.pictures.get(id)?.bitmap.close();
  screen.pictures.delete(id);
}

/** The id Ghostty gives a picture sent without one: the lowest that is free when it has a number, else a high one. */
function freeId(screen: Screen, numbered: boolean): number {
  let id = numbered ? 1 : screen.nextUnnamedId;
  while (screen.pictures.has(id)) id += 1;
  if (!numbered) screen.nextUnnamedId = id + 1;
  return id;
}

/**
 * A canvas over the text, which the mouse goes through; none for a terminal that isn't on the page. xterm.js's own
 * styles put it in the corner.
 */
function addCanvas(term: Terminal): HTMLCanvasElement | null {
  const screen = term.element?.querySelector(".xterm-screen");
  if (!screen) return null;
  const canvas = screen.ownerDocument.createElement("canvas");
  canvas.ariaHidden = "true";
  canvas.style.cssText = "width:100%;height:100%;pointer-events:none;z-index:2";
  screen.append(canvas);
  return canvas;
}
