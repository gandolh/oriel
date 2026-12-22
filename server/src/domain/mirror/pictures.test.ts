import { afterEach, describe, expect, it, vi } from "vitest";
import { picturesOf, rowsOf, snapshotOf, terminalOf, testGhostty, type ShownPicture } from "../../testing/ghostty.js";
import { kittyCommand, kittyPicture, picturePixels } from "../../testing/kitty-picture.js";
import { BlockMirror } from "./block-mirror.js";
import type { GhosttyTerminal } from "./ghostty/binding.js";

const COLS = 20;
const ROWS = 10;
const LEAVE_ALTERNATE = "\x1b[?1049l";

let mirrors: BlockMirror[] = [];
let terminals: GhosttyTerminal[] = [];

afterEach(() => {
  for (const mirror of mirrors) mirror.dispose();
  for (const terminal of terminals) terminal.free();
  mirrors = [];
  terminals = [];
  vi.useRealTimers();
});

interface Watched {
  mirror: BlockMirror;
  restarts: () => number;
  redraws: number[];
}

/** A live mirror of a 20x10 block whose terminal held `first` when Rex's snapshot of it was made. */
function watch(first = ""): Watched {
  let restarts = 0;
  const redraws: number[] = [];
  const mirror = new BlockMirror({
    ghostty: testGhostty(),
    format: { vt: () => Promise.reject(new Error("a picture never reads Rex's redraw")) },
    restart: () => {
      restarts += 1;
    },
  });
  mirrors.push(mirror);
  mirror.open({ type: "resize", cols: COLS, rows: ROWS }, snapshotOf(first, COLS, ROWS));
  mirror.onRedraw((epoch) => redraws.push(epoch));
  return { mirror, restarts: () => restarts, redraws };
}

function send(mirror: BlockMirror, text: string): void {
  mirror.bytes(Buffer.from(text, "utf8"));
}

function terminal(text: string): GhosttyTerminal {
  const made = terminalOf(text, COLS, ROWS);
  terminals.push(made);
  return made;
}

/** What a viewer that draws pictures holds after a snapshot, and after `later` output. */
function viewerOf(mirror: BlockMirror, later = ""): GhosttyTerminal {
  const snapshot = mirror.snapshot();
  if (!snapshot) throw new Error("no snapshot");
  return terminal(snapshot.data + snapshot.continuation.toString("utf8") + later);
}

/** The screen, history, styles, modes and cursor in one text. */
const drawn = (from: GhosttyTerminal): string => from.formatVt().toString();

const at = (picture: ShownPicture | undefined): unknown =>
  picture && { row: picture.at?.row, col: picture.at?.col, columns: picture.columns, rows: picture.rows };

describe("a snapshot with pictures", () => {
  it("gives a viewer the same pixels, place, cursor and rows", () => {
    const { mirror } = watch("top\r\n");
    send(mirror, `  ${kittyPicture()}AFTER\r\n\x1b[31mred\x1b[0m`);
    const viewer = viewerOf(mirror);
    // The picture is 4 rows from row 1, and its program goes on in the column after its 8, on its last row.
    expect(rowsOf(viewer)).toEqual(["top", "", "", "", "          AFTER", "red"]);
    const [picture, ...others] = picturesOf(viewer);
    expect(others).toEqual([]);
    expect(at(picture)).toEqual({ row: 1, col: 2, columns: 8, rows: 4 });
    expect(picture).toMatchObject({ imageId: 7, width: 64, height: 64 });
    expect(picture?.pixels.equals(picturePixels())).toBe(true);
    viewer.write(Buffer.from("X"));
    expect(rowsOf(viewer).at(-1)).toBe("redX");
  });

  it("keeps the pictures Rex's own snapshot brings", () => {
    const { mirror } = watch(`top\r\n${kittyPicture()}AFTER`);
    const [picture] = picturesOf(viewerOf(mirror));
    expect(at(picture)).toEqual({ row: 1, col: 0, columns: 8, rows: 4 });
    expect(picture?.pixels.equals(picturePixels())).toBe(true);
  });

  it("sends a picture that is kept but not shown, so its program can still show it", () => {
    const { mirror } = watch();
    send(mirror, kittyCommand("a=t,f=32,i=9,s=64,v=64", picturePixels()));
    const viewer = viewerOf(mirror, kittyCommand("a=p,i=9,c=2,r=1"));
    expect(at(picturesOf(viewer)[0])).toEqual({ row: 0, col: 0, columns: 2, rows: 1 });
  });

  it("keeps every way a picture was placed: part of it, off its cell, in layers and twice", () => {
    const { mirror } = watch();
    const program =
      kittyCommand("a=t,f=24,i=3,s=2,v=2", Buffer.from("aaabbbcccddd")) +
      `one\r\n${kittyCommand("a=p,i=3,p=5,c=3,r=2,x=1,y=1,w=1,h=1,X=2,Y=3,z=-4,C=1")}` +
      `\x1b[8;4H${kittyCommand("a=p,i=3,c=1,r=1,C=1")}`;
    send(mirror, program);
    const shown = picturesOf(viewerOf(mirror));
    expect(shown.map(at)).toEqual([
      { row: 1, col: 0, columns: 3, rows: 2 },
      { row: 7, col: 3, columns: 1, rows: 1 },
    ]);
    expect(shown[0]).toMatchObject({
      placementId: 5,
      sourceX: 1,
      sourceY: 1,
      sourceWidth: 1,
      sourceHeight: 1,
      xOffset: 2,
      yOffset: 3,
      z: -4,
    });
    expect(shown[0]?.pixels.toString()).toBe("aaabbbcccddd");
  });

  it("keeps a picture behind a full-screen program, and the program's own", () => {
    const { mirror } = watch("shell\r\n");
    send(mirror, `${kittyPicture()}\r\nprompt`);
    send(mirror, `\x1b[?1049h\x1b[HTUI\r\n${kittyCommand("a=T,f=24,i=8,s=1,v=1,c=2,r=1", Buffer.from("xyz"))}`);
    const viewer = viewerOf(mirror);
    expect(rowsOf(viewer)[0]).toBe("TUI");
    expect(picturesOf(viewer).map((picture) => picture.pixels.toString())).toEqual(["xyz"]);
    viewer.write(Buffer.from(LEAVE_ALTERNATE));
    expect(rowsOf(viewer)).toEqual(["shell", "", "", "", "", "prompt"]);
    const [behind, ...others] = picturesOf(viewer);
    expect(others).toEqual([]);
    expect(at(behind)).toEqual({ row: 1, col: 0, columns: 8, rows: 4 });
    expect(behind?.pixels.equals(picturePixels())).toBe(true);
  });

  it.each([
    { name: "partly off the top", lines: 8 },
    { name: "far into the history", lines: 200 },
  ])("keeps a picture that has scrolled $name, in its own rows", ({ lines }) => {
    const { mirror } = watch();
    const later = Array.from({ length: lines }, (_, i) => `later ${i}`).join("\r\n");
    send(mirror, `a\r\nb\r\n${kittyPicture()}\r\n${later}`);
    const viewer = viewerOf(mirror);
    const rows = rowsOf(viewer);
    expect(rows.slice(0, 7)).toEqual(["a", "b", "", "", "", "", "later 0"]);
    expect(rows.at(-1)).toBe(`later ${lines - 1}`);
    expect(rows).toHaveLength(6 + lines);
    const [picture] = picturesOf(viewer);
    expect(at(picture)).toEqual({ row: 2, col: 0, columns: 8, rows: 4 });
    expect(picture?.pixels.equals(picturePixels())).toBe(true);
  });

  it("leaves out a deleted picture, and keeps the one beside it", () => {
    const { mirror } = watch();
    const small = (id: number, colour: string): string =>
      kittyCommand(`a=T,f=24,i=${id},s=1,v=1,c=2,r=1`, Buffer.from(colour));
    send(mirror, `${small(1, "one")}\r\n${small(2, "two")}\r\n`);
    expect(picturesOf(viewerOf(mirror))).toHaveLength(2);
    send(mirror, kittyCommand("a=d,d=I,i=1"));
    const viewer = viewerOf(mirror, kittyCommand("a=p,i=1"));
    expect(picturesOf(viewer).map((picture) => [picture.imageId, picture.pixels.toString()])).toEqual([[2, "two"]]);
  });

  it("changes nothing else a viewer draws: wrapped lines, colours, links, a scrolling region and the cursor", () => {
    const { mirror } = watch();
    const small = kittyCommand("a=p,i=4,c=2,r=1,C=1");
    const program =
      `${kittyCommand("a=t,f=24,i=4,s=1,v=1", Buffer.from("xyz"))}\x1b[44m${"w".repeat(50)}\x1b[2A${small}\x1b[2B\r\n\x1b[1;32mbold${small}  \x1b[0m\r\n` +
      `\x1b]8;;http://a.test\x1b\\link${small} on\x1b]8;;\x1b\\ off   \r\n日本${small}\r\n\x1b[2;8r\x1b[6;5H`;
    send(mirror, program);
    const viewer = viewerOf(mirror);
    expect(drawn(viewer)).toBe(drawn(terminal(program)));
    expect(picturesOf(viewer).map((picture) => picture.at)).toEqual([
      { row: 0, col: 10 },
      { row: 3, col: 4 },
      { row: 4, col: 4 },
      { row: 5, col: 4 },
    ]);
  });

  it("gives a picture sent with no size in cells the cells Rex gives it, 8 by 16 pixels each", () => {
    const { mirror } = watch();
    send(mirror, `${kittyCommand("a=T,f=32,i=5,s=64,v=64", picturePixels())}AFTER`);
    // 64 by 64 pixels is 8 columns of 8 and 4 rows of 16.
    expect(rowsOf(viewerOf(mirror))).toEqual(["", "", "", "        AFTER"]);
  });

  it("follows the cell size a resize gives", () => {
    const { mirror } = watch();
    mirror.resize({ type: "resize", cols: COLS, rows: ROWS, cell_width_px: 16, cell_height_px: 32 });
    send(mirror, `${kittyCommand("a=T,f=32,i=5,s=64,v=64", picturePixels())}AFTER`);
    expect(rowsOf(viewerOf(mirror))).toEqual(["", "    AFTER"]);
  });
});

describe("a picture the copy refuses", () => {
  const path = kittyCommand("a=T,f=100,t=f,i=7", Buffer.from("/tmp/picture.png"));

  it.each([
    { name: "sent as a path", picture: path },
    { name: "sent as a path to show later", picture: kittyCommand("a=t,f=100,t=f,i=7", Buffer.from("/tmp/a.png")) },
    { name: "in a piece over 64 KiB", picture: kittyCommand("a=T,f=32,i=7,s=200,v=100", Buffer.alloc(80_000), 1e6) },
    { name: "over 16 MiB", picture: kittyCommand("a=T,f=32,i=7,s=2100,v=2000", Buffer.alloc(2100 * 2000 * 4)) },
    { name: "that was never sent", picture: kittyCommand("a=p,i=7") },
  ])("starts the stream over once quiet, for one $name", ({ picture }) => {
    vi.useFakeTimers();
    const { mirror, restarts } = watch();
    send(mirror, `${picture}AFTER`);
    expect(mirror.getState()).toBe("live");
    expect(restarts()).toBe(0);
    vi.advanceTimersByTime(300);
    expect(restarts()).toBe(1);
    expect(mirror.getState()).toBe("opening");
  });

  it("takes one just inside the 16 MiB, and drops the oldest for it", () => {
    vi.useFakeTimers();
    const { mirror, restarts } = watch();
    send(mirror, kittyPicture());
    send(mirror, kittyCommand("a=T,f=32,i=8,s=2048,v=2047,c=2,r=1", Buffer.alloc(2048 * 2047 * 4, 1)));
    vi.advanceTimersByTime(60_000);
    expect(restarts()).toBe(0);
    const [kept, ...others] = picturesOf(viewerOf(mirror));
    expect(others).toEqual([]);
    expect(kept?.imageId).toBe(8);
    expect(kept?.pixels.length).toBe(16_769_024);
  });

  it("isn't mistaken for a query, a deletion or an animation's control", () => {
    vi.useFakeTimers();
    const { mirror, restarts } = watch();
    send(mirror, kittyCommand("a=q,i=1,s=1,v=1,f=24", Buffer.from("xyz")));
    send(mirror, kittyCommand("a=q,i=1,t=f,f=100", Buffer.from("/tmp/a.png")));
    send(mirror, kittyCommand("a=d,d=I,i=7") + kittyCommand("a=a,i=7,s=3"));
    vi.advanceTimersByTime(60_000);
    expect(restarts()).toBe(0);
  });

  it("starts over at most twice in a minute, 5 seconds apart, and keeps the terminal open between", () => {
    vi.useFakeTimers();
    const { mirror, restarts } = watch();
    const rexSnapshot = snapshotOf("", COLS, ROWS);
    const startedAt: number[] = [];
    // A program that sends a refused picture every half second for two minutes.
    for (let ms = 0; ms < 120_000; ms += 500) {
      expect(mirror.getState()).toBe("live");
      send(mirror, path);
      vi.advanceTimersByTime(500);
      if (restarts() === startedAt.length) continue;
      startedAt.push(ms);
      mirror.startOver();
      mirror.open({ type: "resize", cols: COLS, rows: ROWS }, rexSnapshot);
    }
    expect(startedAt).toHaveLength(4);
    const [first = 0, second = 0, third = 0, fourth = 0] = startedAt;
    expect(first).toBe(0);
    expect(second - first).toBeGreaterThanOrEqual(5_000);
    expect(third - first).toBeGreaterThanOrEqual(60_000);
    expect(fourth - second).toBeGreaterThanOrEqual(60_000);
  });
});

describe("a viewer that followed the output past a picture", () => {
  it.each([1, 2, 9, 5000])("gets one snapshot once quiet, its command cut after %i bytes", (cut) => {
    vi.useFakeTimers();
    const { mirror, redraws, restarts } = watch("IMG\r\n");
    const picture = kittyPicture();
    send(mirror, picture.slice(0, cut));
    send(mirror, `${picture.slice(cut)}\r\n`);
    expect(redraws).toEqual([]);
    vi.advanceTimersByTime(300);
    expect(redraws).toEqual([1]);
    vi.advanceTimersByTime(60_000);
    expect(redraws).toEqual([1]);
    expect(restarts()).toBe(0);
    expect(mirror.getState()).toBe("live");
  });

  it("gets one when Rex's snapshot was made between two pieces of the picture", () => {
    vi.useFakeTimers();
    const picture = kittyPicture();
    const cut = picture.indexOf("\x1b_Gm=");
    const { mirror, redraws } = watch(`IMG\r\n${picture.slice(0, cut)}`);
    send(mirror, `${picture.slice(cut)}AFTER`);
    vi.advanceTimersByTime(300);
    expect(redraws).toEqual([1]);
    const viewer = viewerOf(mirror);
    expect(rowsOf(viewer)).toEqual(["IMG", "", "", "", "        AFTER"]);
    expect(picturesOf(viewer)[0]?.pixels.equals(picturePixels())).toBe(true);
  });

  it("gets none for output without a picture, or one that leaves the cursor where it was", () => {
    vi.useFakeTimers();
    const { mirror, redraws } = watch();
    send(mirror, "plain \x1b_not a picture\x1b\\ text\r\n");
    send(mirror, kittyCommand("a=T,f=24,i=4,s=1,v=1,c=2,r=1,C=1", Buffer.from("xyz")));
    vi.advanceTimersByTime(60_000);
    expect(redraws).toEqual([]);
  });

  it("gets one when it joined between two pieces of a picture, since it never had the first", () => {
    vi.useFakeTimers();
    const { mirror, redraws } = watch();
    const picture = kittyCommand("a=T,f=32,i=7,s=64,v=64,c=2,r=1,C=1", picturePixels());
    send(mirror, picture.slice(0, 5000));
    expect(picturesOf(viewerOf(mirror))).toEqual([]);
    vi.advanceTimersByTime(60_000);
    expect(redraws).toEqual([]);
    send(mirror, picture.slice(5000));
    vi.advanceTimersByTime(300);
    expect(redraws).toEqual([1]);
    expect(picturesOf(viewerOf(mirror))).toHaveLength(1);
  });
});
