// Runs inside a terminal: what the terminal tells a program. Writes JSON to the path given; prints nothing.
// See README.md beside it.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { png } from "./picture.mjs";
import { ask, closeTty, hex, openTty, spelled } from "./tty.mjs";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: query.mjs <output.json>");

// Only these variables are read, never the rest of the environment.
const NAMES = /^(TERM|COLORTERM|TERM_PROGRAM|TERM_PROGRAM_VERSION|KITTY_.+|GHOSTTY_.+)$/;
const pick = (entries) => Object.fromEntries(entries.filter(([name]) => NAMES.test(name)).sort());

// The same variables in the environment the parent process (the shell) started with, before its startup files ran.
function parentStart() {
  try {
    const entries = readFileSync(`/proc/${process.ppid}/environ`, "utf8")
      .split("\0")
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]);
    return { parent: readFileSync(`/proc/${process.ppid}/comm`, "utf8").trim(), env: pick(entries) };
  } catch {
    return null;
  }
}

// Two more Kitty graphics queries, not in the brief's list: the probes' PNG sent as a file path (t=f; Rex takes only
// PNG that way) and one pixel as a temporary file (t=t, whose name must hold "tty-graphics-protocol"), to learn
// whether a program may send a path instead of the picture's bytes.
const pngFile = join(dirname(out), "picture.png");
const tempFile = join(dirname(out), "tty-graphics-protocol-19.rgb");
writeFileSync(pngFile, png());
writeFileSync(tempFile, Buffer.from([255, 0, 0]));
const path64 = (path) => Buffer.from(path).toString("base64");

const QUERIES = [
  ["Kitty graphics query", "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\"],
  ["Kitty graphics query, a PNG file (t=f)", `\x1b_Gi=32,a=q,t=f,f=100;${path64(pngFile)}\x1b\\`],
  ["Kitty graphics query, a temporary file (t=t)", `\x1b_Gi=33,s=1,v=1,a=q,t=t,f=24;${path64(tempFile)}\x1b\\`],
  ["XTVERSION", "\x1b[>q"],
  ["DA1", ""],
  ["DA2", "\x1b[>c"],
  ["Kitty keyboard query", "\x1b[?u"],
  ["Cell size in pixels (CSI 16 t)", "\x1b[16t"],
  ["Text area size in pixels (CSI 14 t)", "\x1b[14t"],
];

openTty();
const replies = [];
for (const [name, query] of QUERIES) {
  const { reply, fenced } = await ask(query);
  replies.push({ name, sent: spelled(Buffer.from(query + "\x1b[c")), replyHex: hex(reply), reply: spelled(reply), fenced });
}
closeTty();
writeFileSync(out, JSON.stringify({ env: pick(Object.entries(process.env)), start: parentStart(), replies }, null, 2));
