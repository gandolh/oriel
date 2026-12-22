/** A Kitty graphics command's keys. A value is a number, or the code of its one letter. */
export type Keys = ReadonlyMap<string, number>;

export interface PictureCommand {
  keys: Keys;
  /** Its data as the program sent it, in base64. */
  data: string;
}

const SIGNED_KEYS = "zHV";
/** A longer value is no 32-bit number, so Ghostty passes over its key. */
const VALUE_MAX_LENGTH = 11;

const ESC = 0x1b;
const APC = 0x5f;
const DCS = 0x50;
const GRAPHICS = 0x47;

/** Reads what follows `ESC _ G`; null for a command Ghostty doesn't run because a value in it can't be read. */
export function readCommand(text: string): PictureCommand | null {
  const end = text.indexOf(";");
  if (end < 0 && !/=[^,]*$/.test(text)) return null;
  const keys = new Map<string, number>();
  for (const pair of (end < 0 ? text : text.slice(0, end)).split(",")) {
    const [, key, value = ""] = /^(.)=(.*)$/.exec(pair) ?? [];
    if (key === undefined || value.length > VALUE_MAX_LENGTH) continue;
    const read = /^\D$/.test(value) ? value.charCodeAt(0) : numberOf(value, SIGNED_KEYS.includes(key));
    if (read === null) return null;
    keys.set(key, read);
  }
  return { keys, data: end < 0 ? "" : text.slice(end + 1) };
}

function numberOf(value: string, signed: boolean): number | null {
  if (!/^[+-]?\d+$/.test(value)) return null;
  const number = Number(value);
  return number === (signed ? number | 0 : number >>> 0) ? number : null;
}

export function num(keys: Keys, key: string): number {
  return keys.get(key) ?? 0;
}

export function letter(keys: Keys, key: string, otherwise: string): string {
  const code = keys.get(key);
  return code === undefined ? otherwise : String.fromCharCode(code);
}

/**
 * xterm.js drops every APC string, and picture commands are APC strings (`ESC _ G`). It hands DCS strings to a
 * handler, in order with the text around them, so each command is turned into one (`ESC P G`).
 */
export class CommandFilter {
  private held = new Uint8Array(0);

  /** The bytes to write, without a start of a command cut off at their end: that goes first in the next ones. */
  bytes(data: Uint8Array): Uint8Array {
    const all = new Uint8Array(this.held.length + data.length);
    all.set(this.held);
    all.set(data, this.held.length);
    let end = all.length;
    if (all[end - 1] === ESC) end -= 1;
    else if (all[end - 2] === ESC && all[end - 1] === APC) end -= 2;
    this.held = all.slice(end);
    for (let at = all.indexOf(ESC); at >= 0 && at + 2 < end; at = all.indexOf(ESC, at + 1)) {
      if (all[at + 1] === APC && all[at + 2] === GRAPHICS) all[at + 1] = DCS;
    }
    return all.subarray(0, end);
  }

  /** A whole text that starts afresh, such as a snapshot: what was held belongs to the bytes before it. */
  text(data: string): string {
    this.held = new Uint8Array(0);
    return data.replaceAll("\x1b_G", "\x1bPG");
  }
}
