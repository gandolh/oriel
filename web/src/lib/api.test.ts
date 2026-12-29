// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseBlock,
  chooseWindow,
  closeBlock,
  closeWindow,
  createFolderSession,
  getFolders,
  openWindow,
  RefusedError,
  renameWindow,
  splitDown,
  splitRight,
} from "./api";

const KEY = "k".repeat(24);

let sent: Array<{ method: string; path: string; body: unknown }>;
let answer: () => Response;

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : null;
    sent.push({ method: init?.method ?? "GET", path, body });
    return answer();
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("the calls for windows, blocks and folders", () => {
  it("ask for a new window and for a split on each side", async () => {
    answer = () => Response.json({ windowId: "w2", blockId: "b2" });
    expect(await openWindow("s 1", KEY)).toEqual({ windowId: "w2", blockId: "b2" });
    answer = () => Response.json({ blockId: "b3" });
    expect(await splitRight("s1", "b:2", KEY)).toEqual({ blockId: "b3" });
    expect(await splitDown("s1", "b2", KEY)).toEqual({ blockId: "b3" });
    expect(sent).toEqual([
      { method: "POST", path: "/api/sessions/s%201/windows", body: { idempotencyKey: KEY } },
      { method: "POST", path: "/api/sessions/s1/blocks/b%3A2/split-right", body: { idempotencyKey: KEY } },
      { method: "POST", path: "/api/sessions/s1/blocks/b2/split-down", body: { idempotencyKey: KEY } },
    ]);
  });

  it("close, rename and choose", async () => {
    answer = () => new Response(null, { status: 204 });
    await closeWindow("s1", "w1");
    await renameWindow("s1", "w1", "logs");
    await closeBlock("s1", "b1");
    answer = () => Response.json({ windowId: "w1", blockId: null });
    expect(await chooseWindow("s1", "w1")).toEqual({ windowId: "w1", blockId: null });
    answer = () => Response.json({ windowId: "w1", blockId: "b1" });
    expect(await chooseBlock("s1", "b1")).toEqual({ windowId: "w1", blockId: "b1" });
    expect(sent).toEqual([
      { method: "POST", path: "/api/sessions/s1/windows/w1/close", body: null },
      { method: "POST", path: "/api/sessions/s1/windows/w1/rename", body: { label: "logs" } },
      { method: "POST", path: "/api/sessions/s1/blocks/b1/close", body: null },
      { method: "POST", path: "/api/sessions/s1/windows/w1/choose", body: null },
      { method: "POST", path: "/api/sessions/s1/blocks/b1/choose", body: null },
    ]);
  });

  it("list the folders, and make a session for one by its place and its name", async () => {
    const folders = [
      { name: "atlas", path: "~/code/atlas", exists: true, taken: false, sessionId: null },
      { name: "atlas", path: "~/old/atlas", exists: true, taken: true, sessionId: null },
    ];
    answer = () => Response.json({ folders });
    expect(await getFolders()).toEqual({ folders });
    answer = () => Response.json({ id: "s9", blockId: "b9" });
    expect(await createFolderSession({ place: 0, name: "atlas" }, KEY)).toEqual({ id: "s9", blockId: "b9" });
    expect(sent).toEqual([
      { method: "GET", path: "/api/folders", body: null },
      { method: "POST", path: "/api/sessions", body: { folder: { place: 0, name: "atlas" }, idempotencyKey: KEY } },
    ]);
  });

  it("give a refusal's code and sentence, a code this page doesn't know too", async () => {
    answer = () => Response.json({ code: "last_window", message: "the only tab" }, { status: 409 });
    const refused = await closeWindow("s1", "w1").catch((err: unknown) => err);
    expect(refused).toBeInstanceOf(RefusedError);
    expect(refused).toMatchObject({ code: "last_window", message: "the only tab" });
    answer = () => Response.json({ code: "from_a_later_oriel", message: "no", more: 1 }, { status: 409 });
    await expect(closeBlock("s1", "b1")).rejects.toMatchObject({ code: "from_a_later_oriel", message: "no" });
    answer = () => new Response("<html>", { status: 502 });
    await expect(openWindow("s1", KEY)).rejects.toMatchObject({ code: null });
  });

  it("leave out what a newer server's answer holds beside the fields they know", async () => {
    answer = () => Response.json({ windowId: "w2", blockId: "b2", folder: "atlas" });
    expect(await openWindow("s1", KEY)).toEqual({ windowId: "w2", blockId: "b2" });
    answer = () => Response.json({ windowId: "w2", blockId: "b2", folder: "atlas" });
    expect(await chooseWindow("s1", "w2")).toEqual({ windowId: "w2", blockId: "b2" });
  });
});
