// Counts the control sequences in a program's bytes by kind, never keeping a payload, and says which kinds the
// installed xterm.js handles, read from its own source (the package's source map carries InputHandler.ts).
import { readFileSync } from "node:fs";

const ESC = 0x1b;

// `key` names the handler xterm.js would need: OSC:<n>, APC, DCS:<intermediates><final>, MODE:<n>,
// CSI:<prefix><intermediates><final>, WINOP:<n>, ESC:<intermediates><final>.
export type Kind = { count: number; key: string };

const visible = (s: string): string => s.replace(/ /g, "SP ");

// One kind per sequence: OSC by number (and 133's mark letter), APC by its first letter, DCS by its intermediates
// and final byte, CSI only when it has a private prefix, an intermediate, or the final `t` (window operations) or
// `n` (status requests), plain ESC sequences by intermediates and final. Other plain CSI (SGR, cursor moves,
// erases) isn't counted.
export function tally(bytes: Buffer): Map<string, Kind> {
  const kinds = new Map<string, Kind>();
  const add = (label: string, key: string): void => {
    const kind = kinds.get(label) ?? { count: 0, key };
    kind.count++;
    kinds.set(label, kind);
  };
  const s = bytes.toString("latin1");
  const stringEnd = (from: number): number => {
    for (let j = from; j < s.length; j++) {
      if (s.charCodeAt(j) === 0x07) return j + 1;
      if (s.charCodeAt(j) === ESC && s[j + 1] === "\\") return j + 2;
    }
    return s.length;
  };
  let i = 0;
  while (i < s.length) {
    if (s.charCodeAt(i) !== ESC) {
      i++;
      continue;
    }
    const intro = s[i + 1];
    if (intro === "]") {
      const end = stringEnd(i + 2);
      const body = s.slice(i + 2, end);
      const number = /^\d+/.exec(body)?.[0] ?? "?";
      add(number === "133" ? `OSC 133 ${body[4] ?? "?"}` : `OSC ${number}`, `OSC:${number}`);
      i = end;
    } else if (intro === "_") {
      const end = stringEnd(i + 2);
      if (s.startsWith("rex1;", i + 2)) add("APC rex1 (Rex's own message)", "REX1");
      else add(`APC ${s[i + 2] ?? "?"}`, "APC");
      i = end;
    } else if (intro === "P") {
      const end = stringEnd(i + 2);
      const head = /^([0-9;]*)([ -/]*)([@-~])/.exec(s.slice(i + 2, end));
      const name = head ? `${head[2]}${head[3]}` : "?";
      add(`DCS ${visible(name)}`, `DCS:${name}`);
      i = end;
    } else if (intro === "[") {
      const m = /^([<=>?]?)([0-9;:]*)([ -/]*)([@-~])/.exec(s.slice(i + 2, i + 66));
      if (!m) {
        i += 2;
        continue;
      }
      const [all, prefix, params, inter, final] = m as unknown as [string, string, string, string, string];
      const key = `CSI:${prefix}${inter}${final}`;
      if (prefix === "?" && (final === "h" || final === "l")) {
        for (const mode of params.split(";")) add(`CSI ? ${mode} ${final}`, `MODE:${mode}`);
      } else if (prefix === ">" && final === "u") add("CSI > u (Kitty keyboard push)", key);
      else if (prefix === "<" && final === "u") add("CSI < u (Kitty keyboard pop)", key);
      else if (prefix === "=" && final === "u") add("CSI = u (Kitty keyboard set)", key);
      else if (prefix === "?" && final === "u") add("CSI ? u (Kitty keyboard query)", key);
      else if (prefix === ">" && final === "m") add(`CSI > ${params.split(";")[0]} m (modifyOtherKeys)`, key);
      else if (prefix || inter) add(`CSI ${prefix}${params ? " … " : " "}${visible(inter)}${final}`.replace(/\s+/g, " "), key);
      else if (final === "t") add(`CSI ${params.split(";")[0]} t`, `WINOP:${params.split(";")[0]}`);
      else if (final === "n") add(`CSI ${params} n (status report request)`, "CSI:n");
      i += 2 + all.length;
    } else if (intro !== undefined) {
      const m = /^([ -/]*)([0-~])/.exec(s.slice(i + 1, i + 8));
      if (m) add(`ESC ${visible(m[1] ?? "")}${m[2]}`, `ESC:${m[1]}${m[2]}`);
      i += 1 + (m ? m[0].length : 1);
    } else i++;
  }
  return kinds;
}

export type XtermSupport = { version: string; handles: (key: string) => string };

export function xtermSupport(): XtermSupport {
  const root = new URL("../../../node_modules/@xterm/xterm/", import.meta.url);
  const { version } = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as { version: string };
  const map = JSON.parse(readFileSync(new URL("lib/xterm.mjs.map", root), "utf8")) as {
    sources: string[];
    sourcesContent: string[];
  };
  const src = map.sourcesContent[map.sources.findIndex((s) => s.endsWith("common/InputHandler.ts"))] ?? "";
  if (!src) throw new Error("InputHandler.ts is not in xterm.js's source map");
  const osc = new Set([...src.matchAll(/registerOscHandler\((\d+),/g)].map((m) => m[1]));
  const dcs = new Set(
    [...src.matchAll(/registerDcsHandler\(\{ intermediates: '(.)', final: '(.)' \}/g)].map((m) => `${m[1]}${m[2]}`),
  );
  const csi = new Set(
    [...src.matchAll(/registerCsiHandler\(\{ (?:prefix: '(.)', )?(?:intermediates: '(.+?)', )?final: '(.)' \}/g)].map(
      (m) => `${m[1] ?? ""}${(m[2] ?? "").replace(/\\'/g, "'")}${m[3]}`,
    ),
  );
  const esc = new Set(
    [...src.matchAll(/registerEscHandler\(\{ (?:intermediates: '(.)', )?final: '(.)' \}/g)].map((m) => `${m[1] ?? ""}${m[2]}`),
  );
  // Charset designations are registered in a loop, one per intermediate, for every charset xterm.js knows.
  const charsets = new Set([...src.matchAll(/registerEscHandler\(\{ intermediates: '(.)', final: flag \}/g)].map((m) => m[1]));
  const modeBody = src.slice(src.indexOf("public setModePrivate("), src.indexOf("public resetMode("));
  const modes = new Set([...modeBody.matchAll(/case (\d+):/g)].map((m) => m[1]));
  const windowOps = src.slice(src.indexOf("public windowOptions("), src.indexOf("public saveCursor("));
  const winops = new Set([...windowOps.matchAll(/case (\d+):/g)].map((m) => m[1]));
  const yes = (b: boolean): string => (b ? "yes" : "no");
  return {
    version,
    handles(key) {
      const [type, name = ""] = key.split(/:(.*)/s);
      switch (type) {
        case "OSC":
          return yes(osc.has(name));
        case "APC":
          return "no: parsed and dropped";
        case "REX1":
          return "not passed on: Oriel's server takes these out";
        case "DCS":
          return yes(dcs.has(name));
        case "MODE":
          return yes(modes.has(name));
        case "CSI":
          return yes(csi.has(name));
        case "WINOP":
          return winops.has(name) ? "parsed; does nothing unless the page sets windowOptions (it sets none)" : "no";
        case "ESC":
          return yes(esc.has(name) || name === "\\" || (name.length === 2 && charsets.has(name[0])));
        default:
          return "?";
      }
    },
  };
}
