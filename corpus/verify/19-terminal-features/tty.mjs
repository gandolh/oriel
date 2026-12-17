// For the programs run inside a terminal: raw mode, a query fenced by DA1, and its reply read up to DA1's answer.
// The terminal answers on the program's input, so nothing here reaches the data stream except what is written.
const DA1 = "\x1b[c";
const DA1_REPLY = /\x1b\[\?[0-9;]*c/;

let pending = Buffer.alloc(0);
let wake = null;

export function openTty() {
  process.stdin.setRawMode(true);
  process.stdin.on("data", (data) => {
    pending = Buffer.concat([pending, data]);
    wake?.();
  });
  process.stdin.resume();
}

export function closeTty() {
  process.stdin.setRawMode(false);
  process.stdin.pause();
}

export function write(text) {
  return new Promise((resolve) => process.stdout.write(text, () => resolve()));
}

// Writes `bytes` then DA1, and returns everything the terminal answered up to and including DA1's reply.
export async function ask(bytes, timeoutMs = 3000) {
  await write(Buffer.concat([Buffer.from(bytes), Buffer.from(DA1)]));
  const end = Date.now() + timeoutMs;
  for (;;) {
    const match = DA1_REPLY.exec(pending.toString("latin1"));
    if (match) {
      const upTo = match.index + match[0].length;
      const reply = pending.subarray(0, upTo);
      pending = pending.subarray(upTo);
      return { reply, fenced: true };
    }
    if (Date.now() > end) {
      const reply = pending;
      pending = Buffer.alloc(0);
      return { reply, fenced: false };
    }
    await new Promise((resolve) => {
      wake = resolve;
      setTimeout(resolve, 50);
    });
  }
}

export const hex = (bytes) => Buffer.from(bytes).toString("hex").replace(/(..)(?!$)/g, "$1 ");

// The bytes with ESC, BEL and other controls spelled out, for reading a reply by eye.
export function spelled(bytes) {
  return Buffer.from(bytes)
    .toString("latin1")
    .replace(/[\x00-\x1f\x7f]/g, (c) => (c === "\x1b" ? "ESC " : c === "\x07" ? "BEL " : `<${c.charCodeAt(0).toString(16).padStart(2, "0")}>`))
    .replace(/ESC \\/g, "ESC \\ ")
    .trimEnd();
}
