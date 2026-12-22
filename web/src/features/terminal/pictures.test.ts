/// <reference types="node" />
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { REX_CELL, type CellSize } from "@oriel/shared";
import { Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GhosttyTerminal } from "../../../../server/src/domain/mirror/ghostty/binding.js";
import { Pictures as ServerPictures } from "../../../../server/src/domain/mirror/pictures.js";
import { picturesOf, rowsOf, terminalOf } from "../../../../server/src/testing/ghostty.js";
import { kittyCommand, kittyPicture, picturePixels, picturePng } from "../../../../server/src/testing/kitty-picture.js";
import { Pictures } from "./pictures";
import { countWidthsAsUnicode11 } from "./widths";

const COLS = 20;
const ROWS = 10;
const MIB = 1024 * 1024;

/** The browser's decoder, which Node lacks: it keeps the pixels, and reads a PNG as `picturePng` writes them. */
class FakeBitmap {
  closed = false;
  readonly rgba: Buffer;
  constructor(rgba: Buffer) {
    this.rgba = rgba;
  }
  close(): void {
    this.closed = true;
  }
}

function readTestPng(png: Buffer): Buffer {
  let at = 8;
  let packed: Buffer = Buffer.alloc(0);
  let width = 0;
  while (at < png.length) {
    const length = png.readUInt32BE(at);
    const body = png.subarray(at + 4, at + 8 + length);
    if (crc32(body) !== png.readUInt32BE(at + 8 + length)) throw new Error("a broken chunk");
    if (body.toString("latin1", 0, 4) === "IHDR") width = body.readUInt32BE(4);
    if (body.toString("latin1", 0, 4) === "IDAT") packed = body.subarray(4);
    at += 12 + length;
  }
  const raw = inflateSync(packed);
  const stride = width * 4 + 1;
  return Buffer.concat(
    Array.from({ length: raw.length / stride }, (_, y) => raw.subarray(y * stride + 1, (y + 1) * stride)),
  );
}

beforeEach(() => {
  vi.stubGlobal(
    "ImageData",
    class {
      readonly data: Uint8ClampedArray;
      constructor(data: Uint8ClampedArray) {
        this.data = data;
      }
    },
  );
  vi.stubGlobal("createImageBitmap", async (from: Blob | { data: Uint8ClampedArray }) =>
    from instanceof Blob
      ? new FakeBitmap(readTestPng(Buffer.from(await from.arrayBuffer())))
      : new FakeBitmap(Buffer.from(from.data)),
  );
});

let open: Array<{ dispose(): void }> = [];

afterEach(() => {
  for (const each of open) each.dispose();
  open = [];
  vi.unstubAllGlobals();
});

interface Page {
  term: Terminal;
  pictures: Pictures;
}

function newPage(cols = COLS, rows = ROWS): Page {
  const term = new Terminal({ cols, rows, scrollback: 5000, allowProposedApi: true });
  countWidthsAsUnicode11(term);
  const pictures = new Pictures(term);
  open.push(pictures, term);
  return { term, pictures };
}

/** Waits for the terminal to read everything it was sent. */
const read = ({ term }: Page): Promise<void> => new Promise((resolve) => term.write("", resolve));

const bytes = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, "utf8"));

function rowsOn({ term }: Page): string[] {
  const buffer = term.buffer.active;
  const rows: string[] = [];
  for (let y = 0; y < buffer.length; y += 1) rows.push(buffer.getLine(y)?.translateToString(true).trimEnd() ?? "");
  while (rows.at(-1) === "") rows.pop();
  return rows;
}

/** The judge: the server's copy of a terminal, with its limits. */
function judge(cols = COLS, rows = ROWS, cell: CellSize = REX_CELL): GhosttyTerminal {
  const terminal = terminalOf("", cols, rows);
  terminal.setSize("APC_MAX_BYTES", 64 * 1024);
  terminal.setPictureBytes(16 * MIB);
  terminal.resize(cols, rows, cell);
  open.push({ dispose: () => terminal.free() });
  return terminal;
}

function toRgba(pixels: Buffer, count: number): Buffer {
  if (pixels.length === count * 4) return pixels;
  const rgba = Buffer.alloc(count * 4, 255);
  for (let i = 0; i < count; i += 1) pixels.copy(rgba, i * 4, i * 3, i * 3 + 3);
  return rgba;
}

const short = (rgba: Buffer): string => `${rgba.length}:${crc32(rgba)}`;

/** Where each picture's top left corner is, counted from the top of the history, and which picture it is. */
function shownBy(terminal: GhosttyTerminal): string[] {
  return picturesOf(terminal)
    .filter((shown) => shown.at)
    .map((shown) => `${shown.at?.row},${shown.at?.col} ${short(toRgba(shown.pixels, shown.width * shown.height))}`)
    .sort();
}

function shownOn({ term, pictures }: Page): string[] {
  return pictures
    .pieces()
    .filter((piece) => !piece.placeholders)
    .map(({ picture, clip, to }) => {
      const { rgba } = picture.bitmap as unknown as FakeBitmap;
      return `${clip[1] + term.buffer.active.viewportY},${Math.floor(to[0])} ${short(rgba)}`;
    })
    .sort();
}

interface Seen {
  shown: string[];
  rows: string[];
}

/** What the page and the judge make of the same bytes: the pictures, then the rows with a mark at the cursor. */
async function both(messages: string[], cell?: CellSize): Promise<{ page: Seen; judge: Seen }> {
  const page = newPage();
  if (cell) page.pictures.resize(COLS, ROWS, cell);
  const terminal = judge(COLS, ROWS, cell);
  for (const message of messages) {
    page.pictures.write(bytes(message));
    terminal.write(bytes(message));
  }
  await read(page);
  const shown = { page: shownOn(page), judge: shownBy(terminal) };
  page.pictures.write(bytes("@"));
  terminal.write(bytes("@"));
  await read(page);
  return { page: { shown: shown.page, rows: rowsOn(page) }, judge: { shown: shown.judge, rows: rowsOf(terminal) } };
}

const rgb = (count: number, value = 7): Buffer => Buffer.alloc(count * 3, value);
/** A picture of one RGB pixel per cell-sized block, kept under an id and not shown. */
const kept = (id: number, width = 16, height = 32): string =>
  kittyCommand(`a=t,q=2,f=24,i=${id},s=${width},v=${height}`, rgb(width * height, id));
const lines = (count: number): string => Array.from({ length: count }, (_, i) => `line ${i}`).join("\r\n");

describe("the page agrees with the server's terminal on rows, cursor and places", () => {
  it.each([
    ["shown at once", `one\r\n  ${kittyPicture()}two\r\nthree`],
    ["shown later by its id", `${kept(3)}one\r\n${kittyCommand("a=p,i=3")}two`],
    ["with the cursor told to stay", `${kept(3)}one\r\n${kittyCommand("a=p,i=3,C=1")}two`],
    // 8 by 16 pixels is one cell, and off its corner by 1 pixel it covers 2 by 2.
    ["at an offset that takes another cell", `${kept(3, 8, 16)}ab${kittyCommand("a=p,i=3,X=1,Y=1")}c`],
    ["at an offset past its cell", `${kept(3, 8, 16)}ab${kittyCommand("a=p,i=3,X=99,Y=99")}c`],
    ["sized by columns alone", `${kept(3)}${kittyCommand("a=p,i=3,c=5")}a`],
    ["sized by rows alone", `${kept(3)}${kittyCommand("a=p,i=3,r=3")}a`],
    ["cut to a part of itself", `${kept(3, 80, 80)}${kittyCommand("a=p,i=3,x=8,y=16,w=20,h=20")}a`],
    ["at the bottom of the screen", `${lines(9)}\r\n${kittyPicture()}after`],
    ["taller than the screen", `top\r\n${kept(3)}${kittyCommand("a=p,i=3,c=2,r=25")}after`],
    ["claiming four billion rows", `top\r\n${kept(3)}${kittyCommand("a=p,i=3,c=2,r=4000000000")}after`],
    ["up to the right edge", `${" ".repeat(12)}${kittyPicture()}after`],
    ["past the right edge", `${" ".repeat(15)}${kittyPicture()}after`],
    ["after a full row", `${"w".repeat(COLS)}${kept(3)}${kittyCommand("a=p,i=3")}after`],
    ["in a scrolling region", `${kept(3)}\x1b[1;6r\x1b[5;1H${kittyCommand("a=p,i=3,c=2,r=4")}after`],
    ["under a scrolling region", `${kept(3)}\x1b[1;6r\x1b[9;1H${kittyCommand("a=p,i=3,c=2,r=4")}after`],
    ["with rows counted from a region", `${kept(3)}\x1b[3;8r\x1b[?6h\x1b[2;4H${kittyCommand("a=p,i=3")}after`],
    ["on the other screen", `shell\r\n\x1b[?1049h\x1b[2;3H${kittyPicture()}after`],
    ["on the first screen, after the other", `${kittyPicture()}\r\n\x1b[?1049h${kept(9)}x\x1b[?1049lafter`],
    ["kept by the other screen only", `\x1b[?1049h${kept(9)}\x1b[?1049l${kittyCommand("a=p,i=9")}after`],
    ["scrolled into the history", `${kittyPicture()}\r\n${lines(8)}`],
    ["with its place deleted", `${kittyPicture()}\r\n${kittyCommand("a=d,d=i,i=7")}${kittyCommand("a=p,i=7")}after`],
    ["deleted", `${kittyPicture()}\r\n${kittyCommand("a=d,d=I,i=7")}${kittyCommand("a=p,i=7")}after`],
    ["erased with the screen", `${kittyPicture()}${kept(3)}\x1b[H\x1b[2J${kittyCommand("a=p,i=3")}after`],
    ["erased below the cursor only", `${kittyPicture()}\x1b[H\x1b[J${kittyCommand("a=p,i=7")}after`],
    ["gone in a full reset", `${kittyPicture()}\x1bc${kittyCommand("a=p,i=7")}after`],
    ["sent under a number", `${kittyCommand("a=t,I=5,f=24,s=16,v=32", rgb(512))}${kittyCommand("a=p,I=5")}after`],
    [
      "sent under a number, shown by the id it got",
      `${kept(1)}${kittyCommand("a=t,I=5,f=24,s=8,v=8", rgb(64))}${kittyCommand("a=p,i=2")}after`,
    ],
    ["sent without an id", `${kittyCommand("a=T,f=24,s=16,v=32", rgb(512))}after`],
    ["packed", `${kittyCommand("a=T,f=24,s=16,v=32,o=z", deflateSync(rgb(512)))}after`],
    ["packed as a PNG", `${kittyCommand("a=T,f=100,o=z", deflateSync(picturePng()))}after`],
    ["replaced under its id", `${kittyPicture()}\r\n${kept(7)}${kittyCommand("a=p,i=7")}after`],
    ["moved, by its place's number", `${kept(3)}${kittyCommand("a=p,i=3,p=2")}\r\n${kittyCommand("a=p,i=3,p=2")}after`],
    [
      "beside another place",
      `${kept(3)}${kittyCommand("a=p,i=3,p=1")}\r\n\n${kittyCommand("a=p,i=3,P=3,Q=1,H=4,V=1")}after`,
    ],
    ["drawn by placeholders", `${kept(3)}${kittyCommand("a=p,i=3,U=1,c=2,r=2")}after`],
    [
      "an animation's frame",
      `${kept(3)}${kittyCommand("a=f,i=3,s=16,v=32,f=24", rgb(512))}${kittyCommand("a=a,i=3,s=3")}after`,
    ],
  ])("%s", async (_, program) => {
    const seen = await both([program]);
    expect(seen.page).toEqual(seen.judge);
  });

  it("follows the cell size it is given, for a picture sent without a size", async () => {
    const seen = await both([`${kittyCommand("a=T,f=32,i=5,s=64,v=64", picturePixels())}after`], {
      width: 10,
      height: 21,
    });
    expect(seen.page).toEqual(seen.judge);
  });

  it.each([
    ["the pictures under a cell", "d=p,x=2,y=2"],
    ["the pictures under a cell, by layer", "d=q,x=2,y=2,z=1"],
    ["the pictures in a column", "d=x,x=6"],
    ["the pictures in a row", "d=y,y=5"],
    ["the pictures in a layer", "d=z,z=1"],
    ["the pictures under the cursor", "d=c"],
    ["a range of ids", "d=r,x=3,y=4"],
    ["a range of ids, with their pictures", "d=R,x=3,y=4"],
    ["everything on the screen", "d=a"],
    ["everything on the screen, with the pictures", "d=A"],
    ["one of a picture's places", "d=i,i=3,p=1"],
    ["the newest with a number", "d=n,I=5"],
    ["with a letter that means nothing", "d=k"],
  ])("deletes %s", async (_, what) => {
    const put = (id: number, row: number, col: number, more: string): string =>
      `\x1b[${row};${col}H${kittyCommand(`a=p,i=${id},C=1,${more}`)}`;
    const places = put(3, 1, 1, "p=1") + put(3, 4, 5, "p=2") + put(4, 1, 1, "z=1") + put(5, 6, 9, "z=1");
    const pictures = kept(3) + kept(4) + kept(5) + kittyCommand("a=T,I=5,f=24,s=8,v=8", rgb(64));
    const again = [3, 4, 5].map((id) => kittyCommand(`a=p,i=${id},c=1,r=1`)).join("");
    const seen = await both([`${pictures}${places}\x1b[5;6H${kittyCommand(`a=d,${what}`)}`, again]);
    expect(seen.page).toEqual(seen.judge);
  });

  it("lets a picture leave the other screen with its last row, where the server's keeps it at the top", async () => {
    const program = `\x1b[?1049h${kittyPicture()}`;
    const page = newPage();
    const terminal = judge();
    // From the picture's last row, 3, seven lines more scroll one row and ten scroll four, which is all of it.
    for (const [text, tops] of [
      [`${program}${"\r\n".repeat(7)}`, [-1]],
      ["\r\n\n", [-3]],
      ["\r\nafter", []],
    ] as const) {
      page.pictures.write(bytes(text));
      terminal.write(bytes(text));
      await read(page);
      expect(page.pictures.pieces().map((piece) => piece.to[1])).toEqual(tops);
      expect(rowsOn(page)).toEqual(rowsOf(terminal));
    }
    expect(shownBy(terminal)).toHaveLength(1);
  });

  it.each([
    ["a line feed, under a fixed first row", `\x1b[2;10r\x1b[10;1H\r\n\n`],
    ["line feeds that cut its first row, under a fixed one", `\x1b[3;10r\x1b[10;1H${"\r\n".repeat(3)}`],
    ["line feeds that take all of it past a margin", `\x1b[3;10r\x1b[10;1H${"\r\n".repeat(5)}`],
    ["a line feed, over a fixed last row", `\x1b[1;9r\x1b[9;1H\r\n\n`],
    ["a line feed between margins it crosses", `\x1b[2;5r\x1b[5;1H\r\n\n`],
    ["a line feed over a margin it is under", `\x1b[1;3r\x1b[3;1H\r\n\n`],
    ["a scroll back between margins", `\x1b[2;9r\x1b[2;1H\x1bM\x1bM`],
    ["a scroll back", `\x1b[H\x1bM\x1bM`],
    ["scroll commands between margins", `\x1b[2;9r\x1b[2S\x1b[T`],
    ["a scroll command down", `\x1b[2T`],
    ["lines put in above it", `\x1b[2;1H\x1b[2L`],
    ["lines taken out above it", `\x1b[2;1H\x1b[2M`],
    ["lines put in between margins", `\x1b[2;9r\x1b[2;1H\x1b[2L\x1b[r\x1b[10;1H\r\n`],
  ])("has a picture where the server's terminal has it after %s", async (_, scroll) => {
    const seen = await both([`${kept(3)}a\r\nb\r\nc\r\nd\r\n${kittyCommand("a=p,i=3")}e`, scroll]);
    expect(seen.page).toEqual(seen.judge);
  });

  it("keeps a picture on its line while the page is scrolled through the history", async () => {
    const page = newPage();
    page.pictures.write(bytes(`${lines(20)}\x1b[2;9r\x1b[4;1H${kept(3)}${kittyCommand("a=p,i=3")}`));
    await read(page);
    const top = (): number | undefined => page.pictures.pieces()[0]?.to[1];
    expect(top()).toBe(3);
    page.term.scrollLines(-2);
    expect(top()).toBe(5);
    page.term.scrollToBottom();
    expect(top()).toBe(3);
  });

  it("moves a picture up with its text for a scroll command, which xterm.js keeps no history of", async () => {
    const page = newPage();
    page.pictures.write(bytes(`a\r\nb\r\nc\r\nd\r\n${kittyPicture()}e\x1b[2S`));
    await read(page);
    expect(rowsOn(page)).toEqual(["c", "d", "", "", "", "        e"]);
    expect(page.pictures.pieces().map((piece) => piece.to[1])).toEqual([2]);
  });

  it("drops the same pictures when they pass 16 MiB: one shown nowhere first, then the oldest", async () => {
    const big = (id: number, keys: string): string =>
      kittyCommand(`${keys},q=2,f=24,o=z,i=${id},s=1400,v=1400,c=1,r=1`, deflateSync(rgb(1400 * 1400, id)));
    // Each is 5.6 MiB, so a third pushes one out.
    const program = big(1, "a=T") + big(2, "a=t") + big(3, "a=T") + big(4, "a=T");
    const again = [1, 2, 3, 4].map((id) => kittyCommand(`a=p,i=${id},c=1,r=1`)).join("");
    const seen = await both([program, again]);
    expect(seen.page).toEqual(seen.judge);
  });
});

describe("a command that is broken or unknown", () => {
  const png = picturePng();
  it.each([
    ["an unknown action", kittyCommand("a=k,i=3")],
    ["no keys", "\x1b_G\x1b\\"],
    ["keys without values", "\x1b_Ga,b;AAAA\x1b\\"],
    ["a number that isn't one", kittyCommand("a=p,i=3,c=1x")],
    ["a number over 32 bits", kittyCommand("a=p,i=4294967299")],
    ["an id that was never sent", kittyCommand("a=p,i=99")],
    ["an id and a number", kittyCommand("a=p,i=3,I=4")],
    ["data that isn't base64", "\x1b_Ga=T,i=9,f=24,s=1,v=1;*!*!\x1b\\"],
    ["a cut PNG", kittyCommand("a=T,i=9,f=100", png.subarray(0, 500))],
    [
      "a PNG with a broken chunk",
      kittyCommand("a=T,i=9,f=100", Buffer.concat([png.subarray(0, 60), png.subarray(61)])),
    ],
    ["a PNG that isn't one", kittyCommand("a=T,i=9,f=100", Buffer.from("a text that is longer than a header"))],
    ["too few pixels", kittyCommand("a=T,i=9,f=24,s=2,v=2", rgb(3))],
    ["no size", kittyCommand("a=T,i=9,f=24", rgb(3))],
    ["an unknown format", kittyCommand("a=T,i=9,f=99,s=1,v=1", rgb(1))],
    ["broken packing", kittyCommand("a=T,i=9,f=24,s=1,v=1,o=z", rgb(1))],
    ["packing that unpacks to too much", kittyCommand("a=T,i=9,f=24,s=1,v=1,o=z", deflateSync(rgb(MIB)))],
    ["a side over 10,000 pixels", kittyCommand("a=T,i=9,f=24,s=10001,v=1", rgb(10_001))],
    ["a path", kittyCommand("a=T,i=9,f=100,t=f", Buffer.from("/tmp/picture.png"))],
    ["a piece over 64 KiB", kittyCommand("a=T,i=9,f=24,s=200,v=100", rgb(20_000), 1e6)],
    ["more than 16 MiB", kittyCommand("a=T,q=2,i=9,f=24,s=2400,v=2400", rgb(2400 * 2400))],
    ["cancelled halfway", "\x1b_Ga=p,i=3\x18"],
    ["ended by another sequence", "\x1b_Ga=p,i=3\x1b[1m"],
    ["another APC string", "\x1b_not a picture\x1b\\"],
    ["one that replaces a picture and fails", kittyCommand("a=T,i=3,f=24,s=2,v=2", rgb(1)) + kittyCommand("a=p,i=3")],
  ])("leaves the text as the server's terminal has it: %s", async (_, broken) => {
    const seen = await both([`${kept(3)}one\r\n${broken}two\r\n${kittyCommand("a=p,i=3")}three`]);
    expect(seen.page).toEqual(seen.judge);
  });
});

describe("a command split between messages", () => {
  it("is read the same, cut at every byte", async () => {
    const small = kittyCommand("a=T,i=2,f=24,s=8,v=32,o=z", deflateSync(rgb(256)), 8);
    const program = `é\x1b[1m${small}x\x1b_no\x1b\\${kittyCommand("a=p,i=2,c=3,r=2")}日`;
    const whole = bytes(program);
    const terminal = judge();
    terminal.write(whole);
    const expected = { rows: rowsOf(terminal), shown: shownBy(terminal) };
    // The picture is 1 column by 2 rows after the é, then x, then 3 by 2.
    expect(expected.rows).toEqual(["é", "  x", "      日"]);
    for (let cut = 1; cut < whole.length; cut += 1) {
      const page = newPage();
      page.pictures.write(whole.slice(0, cut));
      page.pictures.write(whole.slice(cut));
      await read(page);
      expect({ cut, rows: rowsOn(page), shown: shownOn(page) }).toEqual({ cut, ...expected });
    }
  });
});

/** The snapshot the server sends of a terminal that was written this. */
function serverSnapshot(program: string): { data: string; terminal: GhosttyTerminal } {
  const terminal = judge();
  const pictures = new ServerPictures(terminal);
  pictures.write(Buffer.from(program, "utf8"));
  return { data: pictures.formatVt().toString("utf8"), terminal };
}

describe("a snapshot", () => {
  it("brings the pictures the server's terminal has, on the screen and in the history", async () => {
    const { data, terminal } = serverSnapshot(
      `${kept(3)}${kittyPicture()}\r\n${lines(7)}${kittyCommand("a=p,i=3")}end`,
    );
    const page = newPage();
    page.pictures.restart(COLS, ROWS, undefined, data);
    await read(page);
    expect(rowsOn(page)).toEqual(rowsOf(terminal));
    page.term.scrollToTop();
    expect(shownOn(page)).toEqual(shownBy(terminal).filter((shown) => shown.startsWith("0,0 ")));
    page.term.scrollToBottom();
    expect(shownOn(page)).toEqual(shownBy(terminal));
    expect(shownBy(terminal)).toHaveLength(2);
  });

  it("shows its picture when it comes in the middle of a command", async () => {
    const { data, terminal } = serverSnapshot(`${kittyPicture()}after`);
    const page = newPage();
    page.pictures.write(bytes(kittyPicture().slice(0, 300)));
    page.pictures.restart(COLS, ROWS, undefined, data);
    page.pictures.write(bytes("!"));
    terminal.write(bytes("!"));
    await read(page);
    expect(rowsOn(page)).toEqual(rowsOf(terminal));
    expect(shownOn(page)).toEqual(shownBy(terminal));
    expect(shownBy(terminal)).toHaveLength(1);
  });

  it("takes the place of everything written before it, even what wasn't read yet", async () => {
    const page = newPage();
    page.pictures.write(bytes(`old ${kept(3)}${kittyPicture()}\x1b_`));
    page.pictures.restart(30, 6, undefined, "new ");
    page.pictures.write(bytes(`${kittyCommand("a=p,i=3")}${kittyCommand("a=p,i=7")}G`));
    page.pictures.resize(31, 7, undefined);
    await read(page);
    expect(rowsOn(page)).toEqual(["new G"]);
    expect(shownOn(page)).toEqual([]);
    expect([page.term.cols, page.term.rows]).toEqual([31, 7]);
  });
});

describe("placeholders", () => {
  const PLACEHOLDER = "\u{10EEEE}";
  /** The marks for 0, 1 and 2. */
  const [M0, M1, M2] = ["\u0305", "\u030D", "\u030E"];
  const placed = `${kept(3)}${kittyCommand("a=p,i=3,U=1,c=2,r=2,q=2")}`;

  const runs = ({ pictures }: Page): unknown[] =>
    pictures.pieces().map(({ clip, to }) => ({ clip, at: to.slice(0, 2) }));

  it("show the picture's rows where the cells are, with the marks left out after the first", async () => {
    const page = newPage();
    const cells = (row: string): string => `\x1b[38;5;3m${PLACEHOLDER}${row}${M0}${PLACEHOLDER}\x1b[0m`;
    page.pictures.write(bytes(`${placed}ab${cells(M0)}\r\nab${cells(M1)}`));
    await read(page);
    // 16 by 32 pixels fill 2 by 2 cells, whose corner is at column 2 of the first row.
    expect(runs(page)).toEqual([
      { clip: [2, 0, 2, 1], at: [2, 0] },
      { clip: [2, 1, 2, 1], at: [2, 0] },
    ]);
    expect(page.pictures.pieces()[0]?.to).toEqual([2, 0, 2, 2]);
  });

  it("start a new run at a gap, another column or another picture", async () => {
    const page = newPage();
    const cell = `${PLACEHOLDER}${M0}`;
    page.pictures.write(bytes(`${placed}\x1b[38;2;0;0;3m${cell}${M1}x${cell}${M0}${cell}${M0}\x1b[38;5;9m${cell}`));
    await read(page);
    expect(runs(page)).toEqual([
      { clip: [0, 0, 1, 1], at: [-1, 0] },
      { clip: [2, 0, 1, 1], at: [2, 0] },
      { clip: [3, 0, 1, 1], at: [3, 0] },
    ]);
  });

  it("read the high byte of an id from the third mark", async () => {
    const id = 2 * 2 ** 24 + 3;
    const page = newPage();
    const picture = kittyCommand(`a=T,q=2,U=1,c=1,r=1,f=24,i=${id},s=8,v=16`, rgb(128));
    page.pictures.write(bytes(`${picture}\x1b[38;5;3m${PLACEHOLDER}${M0}${M0}${M2}`));
    await read(page);
    expect(runs(page)).toEqual([{ clip: [0, 0, 1, 1], at: [0, 0] }]);
  });

  it("keep a picture's shape, in the middle of its cells", async () => {
    const page = newPage();
    // 16 by 32 pixels in 6 by 2 cells of 8 by 16: as tall as both rows, and 2 of the 6 columns wide.
    const place = kittyCommand("a=p,i=3,U=1,c=6,r=2,q=2");
    page.pictures.write(bytes(`${kept(3)}${place}\x1b[38;5;3m${PLACEHOLDER}${M0}${M0}`));
    await read(page);
    expect(page.pictures.pieces()[0]?.to).toEqual([2, 0, 2, 2]);
  });

  it("count their marks as kitty's list does", async () => {
    const page = newPage();
    // The list's last mark is row 296, and its 101st is column 100. The picture fills 101 of the 297 rows.
    const place = kittyCommand("a=p,i=3,U=1,c=101,r=297,q=2");
    page.pictures.write(bytes(`${kept(3)}${place}\x1b[38;5;3m${PLACEHOLDER}\u{1D244}\u07EB`));
    await read(page);
    expect(page.pictures.pieces()[0]?.to).toEqual([-100, -296 + 98, 101, 101]);
  });
});
