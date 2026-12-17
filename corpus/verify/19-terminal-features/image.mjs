// Runs inside a terminal: one picture shown the three ways the Kitty graphics protocol allows, each between two
// marker rows, and the terminal's answers. Writes JSON to the path given. See README.md beside it.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { placeholderRows, sequences } from "./picture.mjs";
import { ask, closeTty, hex, openTty, spelled, write } from "./tty.mjs";

const [out] = process.argv.slice(2);
if (!out) throw new Error("usage: image.mjs <output.json>");

const { transmit, place, virtual } = sequences();
const sent = [...transmit, place, virtual];
const replies = [];
const answer = async (name, bytes) => {
  const { reply, fenced } = await ask(bytes);
  replies.push({ name, replyHex: hex(reply), reply: spelled(reply), fenced });
};

openTty();
await write("IMG-T\r\n");
await answer("a=T, direct transmission and display", transmit.join(""));
await write("\r\nAFTER-T\r\nIMG-P\r\n");
await answer("a=p, placed again by id", place);
await write("\r\nAFTER-P\r\nIMG-U\r\n");
await answer("a=p,U=1, virtual placement", virtual);
await write(placeholderRows().join("\r\n"));
await write("\r\nAFTER-U\r\n");
closeTty();

const all = Buffer.from(sent.join(""), "latin1");
writeFileSync(
  out,
  JSON.stringify(
    { sent: { sequences: sent.length, bytes: all.length, sha256: createHash("sha256").update(all).digest("hex") }, replies },
    null,
    2,
  ),
);
