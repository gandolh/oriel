import type { IBufferCell, IBufferLine } from "@xterm/xterm";

const PLACEHOLDER = "\u{10EEEE}";

/**
 * The marks that stand for 0, 1, 2 and so on over a placeholder: the 297 of kitty's rowcolumn-diacritics.txt, as
 * pairs in base 36. The first of a pair is how many characters lie between, the second how many marks follow.
 */
const MARKS =
  "lh 1 7 2 1 1 1 1 16 3 6 1 3 3 3 3 4 1 3 1 7 d 7n 5 7e 4 1 3 2 6 6 2 1 2 2 1 k 1 23 8 1r 5 1 2 3b 7 2 4 1 1 " +
  "2 2 2 2 1v 1 1 2 1 2 3 1 2 1 1 3 1 1 1 1 1 1 1 2 4g 7 1 1 y 4 1 9 1 3 1 5 83 1 1 2 17x 2 2 2 r9 3 vx 1 9o 1 " +
  "64 1 2l 8 6m 1 1 7 9o 3 7 2 4 1 67 2 1 7 1 2 4 m n 1 k1 2 2 4 3 2 4 1 5 1 1 1 6 1 2da 3 6m w nsf 1 c 2 36 2 " +
  "dq i ce 1 1 2 3 2 5 2 1 1 ggu 7 2co 1 14 1 13d8 5 w 4 44 3";

let numbers: Map<number, number> | null = null;

function numberOf(mark: string | undefined): number | null {
  if (!numbers) {
    numbers = new Map();
    let next = 0;
    for (const [i, length] of MARKS.split(" ").entries()) {
      for (let left = Number.parseInt(length, 36); left > 0; left -= 1) {
        if (i % 2 === 1) numbers.set(next, numbers.size);
        next += 1;
      }
    }
  }
  return numbers.get(mark?.codePointAt(0) ?? 0) ?? null;
}

/** Cells side by side that show one row of a picture, from `pictureCol` on. */
export interface PlaceholderRun {
  col: number;
  length: number;
  pictureId: number;
  pictureRow: number;
  pictureCol: number;
}

/**
 * The placeholders in a line. A cell's colour is the low 24 bits of the picture's id, and its marks are the row, the
 * column and the id's high byte. A cell that leaves marks out goes on from the one before it.
 */
export function placeholderRuns(line: IBufferLine, cell: IBufferCell): PlaceholderRun[] {
  const runs: PlaceholderRun[] = [];
  if (!line.translateToString(true).includes(PLACEHOLDER)) return runs;
  let open: PlaceholderRun | null = null;
  for (let col = 0; col < line.length; col += 1) {
    line.getCell(col, cell);
    const [first, ...marks] = cell.getChars();
    if (first !== PLACEHOLDER) {
      open = null;
      continue;
    }
    const [row, pictureCol, high] = [numberOf(marks[0]), numberOf(marks[1]), numberOf(marks[2])];
    const low = cell.isFgDefault() ? 0 : cell.getFgColor();
    const goesOn: boolean =
      open !== null &&
      low === open.pictureId % 2 ** 24 &&
      (row === null || row === open.pictureRow) &&
      (pictureCol === null || pictureCol === open.pictureCol + open.length) &&
      (high === null || high === Math.floor(open.pictureId / 2 ** 24));
    if (open && goesOn) {
      open.length += 1;
      continue;
    }
    const pictureId = low + (high ?? 0) * 2 ** 24;
    open = { col, length: 1, pictureId, pictureRow: row ?? 0, pictureCol: pictureCol ?? 0 };
    runs.push(open);
  }
  return runs;
}
