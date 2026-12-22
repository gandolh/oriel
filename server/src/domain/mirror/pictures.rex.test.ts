import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { picturesOf, rowsOf, terminalOf, testGhostty, type ShownPicture } from "../../testing/ghostty.js";
import { kittyCommand, picturePixels, picturePng } from "../../testing/kitty-picture.js";
import { waitFor } from "../../testing/waitFor.js";
import { readFormat, RexClient, RexError, SessionModel } from "../rex/index.js";
import { StreamsManager, type BlockHandle } from "./streams.js";

const runtimeDir = process.env["XDG_RUNTIME_DIR"] ?? join("/run/user", String(process.getuid?.() ?? 1000));
const socketPath = process.env["REX_SOCKET"] ?? join(runtimeDir, "rex", "server.sock");
const label = `oriel-test-${randomBytes(4).toString("hex")}`;
const SHELL = "com.superlogical.terminal.shell";

function withoutBlankEnd(rows: string[]): string[] {
  const kept = rows.map((row) => row.trimEnd());
  while (kept.at(-1) === "") kept.pop();
  return kept;
}

describe("pictures in a block of the real Rex", () => {
  let client: RexClient;
  let streams: StreamsManager | null = null;
  let handle: BlockHandle | null = null;
  let sessionId: string | null = null;
  let blockId = "";
  const folder = mkdtempSync(join(tmpdir(), "oriel-pictures-"));
  const states: string[] = [];

  beforeAll(async () => {
    client = new RexClient({ socketPath, version: "0.0.0-live" });
    client.start();
    await waitFor(() => client.getStatus().state === "ready", "Rex to be ready", 10_000);
    const created = (await client.call("session.create", {
      label,
      initial_windows: [{ window_label: "main", layout: { block: { flavor: SHELL, label: "shell" } } }],
    })) as { session_id: string; initial_windows: Array<{ block_ids: string[] }> };
    sessionId = created.session_id;
    blockId = created.initial_windows[0]?.block_ids[0] ?? "";
    const sessions = new SessionModel(client);
    await sessions.attach(sessionId);
    streams = new StreamsManager({ client, ghostty: testGhostty(), sessions, socketPath });
    handle = streams.acquire(sessionId, blockId);
    await waitFor(() => handle?.state().state === "live", "the block to open", 15_000);
    handle.onState((state) => states.push(state.state));
  });

  afterAll(async () => {
    rmSync(folder, { recursive: true, force: true });
    try {
      handle?.release();
      streams?.close();
      if (sessionId) {
        await client.call("session.destroy", { session_id: sessionId }).catch((err: unknown) => {
          if (!(err instanceof RexError && err.code === "session_not_found")) throw err;
        });
      }
    } finally {
      client.close();
    }
  });

  /**
   * Prints `output` in the block, and returns what a viewer that joins after it draws, and Rex's own rows. Rex answers
   * a picture's command on the shell's input unless it says q=2.
   */
  async function shownAfter(
    name: string,
    output: string,
  ): Promise<{ rows: string[]; rex: string[]; pictures: ShownPicture[] }> {
    if (!sessionId || !handle) throw new Error("the session is not open");
    const file = join(folder, name);
    writeFileSync(file, `start-${name}\r\n${output}\r\nend-${name}\r\n`);
    await client.callBlock(sessionId, blockId, "write", { data: `cat ${file}\n` });
    const deadline = performance.now() + 15_000;
    let rex: string[] = [];
    while (!rex.includes(`end-${name}`)) {
      if (performance.now() > deadline) throw new Error(`timed out waiting for ${name}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      rex = withoutBlankEnd((await readFormat(client, sessionId, blockId, "text")).split("\n"));
    }
    // Longer than the quiet moment after which a refused picture starts the stream over.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await waitFor(() => handle?.state().state === "live", "the block to be live again", 15_000);
    rex = withoutBlankEnd((await readFormat(client, sessionId, blockId, "text")).split("\n"));
    const snapshot = handle.mirror.snapshot();
    if (!snapshot) throw new Error("no snapshot");
    const viewer = terminalOf(snapshot.data, snapshot.cols, snapshot.rows);
    try {
      return { rows: rowsOf(viewer), rex, pictures: picturesOf(viewer) };
    } finally {
      viewer.free();
    }
  }

  it("keeps Rex's rows after a picture sent directly, and the picture under the line before it", async () => {
    const { rows, rex, pictures } = await shownAfter("direct", kittyCommand("a=T,q=2,f=100,i=7,c=8,r=4", picturePng()));
    expect(rows).toEqual(rex);
    const [picture] = pictures;
    expect(rows[(picture?.at?.row ?? 0) - 1]).toBe("start-direct");
    expect(rows.indexOf("end-direct") - rows.indexOf("start-direct")).toBe(5);
    expect(picture?.pixels.equals(picturePixels())).toBe(true);
    expect(states).toEqual([]);
  });

  it("keeps Rex's rows after a picture sent with no size in cells", async () => {
    const { rows, rex, pictures } = await shownAfter("natural", kittyCommand("a=T,q=2,f=100,i=8", picturePng()));
    expect(rows).toEqual(rex);
    expect(pictures.map((picture) => picture.imageId)).toEqual([7, 8]);
    expect(states).toEqual([]);
  });

  it("keeps Rex's rows and the picture after one sent as a path", async () => {
    const png = join(folder, "picture.png");
    writeFileSync(png, picturePng());
    const { rows, rex, pictures } = await shownAfter(
      "path",
      kittyCommand("a=T,q=2,f=100,t=f,i=9,c=8,r=4", Buffer.from(png)),
    );
    expect(rows).toEqual(rex);
    expect(pictures.map((picture) => picture.imageId)).toEqual([7, 8, 9]);
    expect(rows[(pictures[2]?.at?.row ?? 0) - 1]).toBe("start-path");
    expect(pictures[2]?.pixels.equals(picturePixels())).toBe(true);
  });

  it("starts the stream over for a picture it refuses, and has it from Rex's snapshot with the others", async () => {
    states.length = 0;
    const pixels = Buffer.alloc(200 * 100 * 4, 0x5a);
    const { rows, rex, pictures } = await shownAfter(
      "refused",
      kittyCommand("a=T,q=2,f=32,i=10,s=200,v=100,c=8,r=4", pixels, 200_000),
    );
    expect(states).toEqual(["opening", "live"]);
    expect(rows).toEqual(rex);
    expect(pictures.map((picture) => picture.imageId)).toEqual([7, 8, 9, 10]);
    expect(rows[(pictures[3]?.at?.row ?? 0) - 1]).toBe("start-refused");
    expect(pictures[3]?.pixels.equals(pixels)).toBe(true);
  });
});
