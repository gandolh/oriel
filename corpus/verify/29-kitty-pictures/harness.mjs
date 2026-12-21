// The page each candidate runs in. page-check.mjs serves it under the test container's own origin (Playwright's
// page.route), so it opens the block's viewer socket with the key the page stored at sign-in, as Oriel's page does.
// A candidate is an adapter: create, reset, resize, write, rows, screen, pictures, dispose. See README.md beside it.

const VIEWER_PROTOCOL = "oriel.view.v1";
const KEY_PROTOCOL_PREFIX = "oriel.key.";

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

// A full screen of text in 16 colours, one cursor move a row, so nothing wraps: what a redraw of a busy block costs.
export function fullScreen(cols, rows) {
  let out = "\x1b[H\x1b[2J";
  for (let r = 0; r < rows; r++) {
    out += `\x1b[${r + 1};1H`;
    for (let c = 0; c < cols; c += 8) {
      const text = `${String(r).padStart(3, "0")}:${String(c).padStart(3, "0")} `.slice(0, Math.min(8, cols - c));
      out += `\x1b[38;5;${(r * 7 + c) % 16}m${text}`;
    }
  }
  return `${out}\x1b[0m`;
}

export async function run(adapter) {
  const params = new URLSearchParams(location.hash.slice(1));
  const status = { ready: false, snapshots: 0, frames: 0, maxFrame: 0, bytes: 0, resizes: 0, closed: null, errors: [] };
  const host = document.getElementById("term");
  const term = await adapter.create(host, Number(params.get("cols") ?? 80), Number(params.get("rows") ?? 24));

  const key = localStorage.getItem("oriel.key");
  const socket = new WebSocket(params.get("ws"), key ? [VIEWER_PROTOCOL, `${KEY_PROTOCOL_PREFIX}${key}`] : [VIEWER_PROTOCOL]);
  socket.binaryType = "arraybuffer";
  socket.onclose = (event) => (status.closed = event.code);
  socket.onmessage = (event) => {
    try {
      if (event.data instanceof ArrayBuffer) {
        status.frames++;
        status.bytes += event.data.byteLength;
        status.maxFrame = Math.max(status.maxFrame, event.data.byteLength);
        term.write(new Uint8Array(event.data));
        return;
      }
      const message = JSON.parse(event.data);
      if (message.type === "snapshot") {
        status.snapshots++;
        status.maxFrame = Math.max(status.maxFrame, event.data.length);
        term.reset();
        term.resize(message.cols, message.rows);
        term.write(message.data);
        status.size = `${message.cols}x${message.rows}`;
        status.ready = true;
      } else if (message.type === "resize") {
        status.resizes++;
        term.resize(message.cols, message.rows);
        status.size = `${message.cols}x${message.rows}`;
      }
    } catch (error) {
      status.errors.push(String(error));
    }
  };

  window.spike = {
    status,
    rows: () => term.rows(),
    screen: () => term.screen(),
    pictures: () => term.pictures(),
    // Rows, pictures and the snapshot count in one call, so they describe the same moment.
    sample: () => ({ rows: term.rows(), pictures: term.pictures(), snapshots: status.snapshots }),
    claim: (cols, rows) => socket.send(JSON.stringify({ type: "resize", cols, rows, claim: true })),
    close: () => socket.close(1000),
    // What a block costs to draw, in steps page-check.mjs brackets with Chromium's own task timings: a fresh
    // terminal of this candidate, then a full screen of text, then the picture (brief 19's bytes), each written and
    // followed by three frames (and a short wait for pictures decoded off the main thread).
    async costPrepare(cols, rows) {
      const box = document.createElement("div");
      box.className = "cost";
      document.body.append(box);
      this.costTerm = { box, term: await adapter.create(box, cols, rows), cols, rows };
      for (let i = 0; i < 3; i++) await frame();
    },
    async costWrite(what, pictureBytes) {
      const { term: fresh, cols, rows } = this.costTerm;
      const start = performance.now();
      fresh.write(what === "text" ? fullScreen(cols, rows) : `\x1b[H${pictureBytes}`);
      const write = performance.now() - start;
      for (let i = 0; i < 3; i++) await frame();
      if (what === "picture") {
        await new Promise((resolve) => setTimeout(resolve, 200));
        for (let i = 0; i < 3; i++) await frame();
      }
      return { write, pictures: fresh.pictures() };
    },
    costDispose() {
      this.costTerm.term.dispose();
      this.costTerm.box.remove();
      this.costTerm = null;
    },
  };
}
