// Step 4's program, run inside a terminal: one picture of 1 MB or 5 MB of base64 (raw RGBA noise, f=32, so its size
// is exact), sent with a=T in 4,096-byte chunks as kitty's own tools send them, scaled into 16x6 cells, between the
// rows IMG-BIG and AFTER-BIG. Writes what it sent and Rex's answer to the path given. See README.md beside it.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { ask, closeTty, openTty, spelled, write } from "../19-terminal-features/tty.mjs";

const SIZES = { 1: [512, 384], 5: [1024, 960] }; // RGBA bytes x 4/3 = 1 MiB and 5 MiB of base64
const [mb, out] = process.argv.slice(2);
if (!SIZES[mb] || !out) throw new Error("usage: big.mjs <1|5> <output.json>");
const [width, height] = SIZES[mb];
const data = randomBytes(width * height * 4).toString("base64");
const chunks = [];
for (let at = 0; at < data.length; at += 4096) {
  const more = at + 4096 < data.length ? 1 : 0;
  const keys = at === 0 ? `a=T,f=32,s=${width},v=${height},i=29,c=16,r=6,m=${more}` : `m=${more}`;
  chunks.push(`\x1b_G${keys};${data.slice(at, at + 4096)}\x1b\\`);
}

openTty();
await write("IMG-BIG\r\n");
const started = Date.now();
const { reply, fenced } = await ask(chunks.join(""), 30_000);
const ms = Date.now() - started;
await write("\r\nAFTER-BIG\r\n");
closeTty();
writeFileSync(out, JSON.stringify({ width, height, base64Bytes: data.length, sequences: chunks.length, bytes: chunks.join("").length, reply: spelled(reply), fenced, ms }));
