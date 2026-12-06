import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeRex } from "../../testing/fake-rex.js";
import { scriptFormat } from "../../testing/fake-rex-format.js";
import { waitFor } from "../../testing/waitFor.js";
import { RexClient } from "./client.js";
import { readFormat } from "./format.js";

let fake: FakeRex;
let client: RexClient;

beforeEach(async () => {
  fake = new FakeRex();
  await fake.listen();
  client = new RexClient({ socketPath: fake.socketPath, version: "0.0.0" });
  client.start();
  await waitFor(() => client.getStatus().state === "ready", "ready");
});

afterEach(async () => {
  client.close();
  await fake.stop();
});

describe("readFormat", () => {
  it("reads a screen that fits in one reply", async () => {
    scriptFormat(fake, { vt: "short", text: "short" }, 1000);
    expect(await readFormat(client, "s", "b", "vt")).toBe("short");
  });

  it("pages a long screen with blob_read by byte offset, across multi-byte characters", async () => {
    const vt = "\x1b[31mlines é中\u{1f600} ".repeat(40);
    const handle = scriptFormat(fake, { vt, text: "x" }, 17);
    expect(await readFormat(client, "s", "b", "vt")).toBe(vt);
    expect(handle.blobReads).toBeGreaterThan(3);
  });

  it("asks for the vt form with every extra, and for text without them", async () => {
    const handle = scriptFormat(fake, { vt: "v", text: "t" }, 100);
    await readFormat(client, "s", "b", "vt");
    await readFormat(client, "s", "b", "text");
    expect(handle.formatArgs[0]).toMatchObject({
      format: "vt",
      extra_tabstops: true,
      extra_kitty_keyboard: true,
      max_bytes: 983040,
    });
    expect(Object.keys(handle.formatArgs[0] ?? {}).filter((k) => k.startsWith("extra_"))).toHaveLength(12);
    expect(handle.formatArgs[1]).toEqual({ format: "text", max_bytes: 983040 });
  });
});
