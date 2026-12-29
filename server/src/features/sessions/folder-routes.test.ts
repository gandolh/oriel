import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RexClient, SessionModel } from "../../domain/rex/index.js";
import { StatusModel } from "../../domain/status/index.js";
import { cookieOnlyHeaders, ownerHeaders } from "../../testing/access.js";
import { buildTestApp, TEST_CONFIG, TEST_VERSION } from "../../testing/buildTestApp.js";
import { FakeLayout } from "../../testing/fake-rex-layout.js";
import { FakeError, FakeRex } from "../../testing/fake-rex.js";
import { waitFor } from "../../testing/waitFor.js";

const KEY = "a1b2c3d4e5f6a7b8c9d0";
const KEY_2 = "b1b2c3d4e5f6a7b8c9d0";
const SHELL = "com.superlogical.terminal.shell";

let root: string;
let foldersFile: string;
let fake: FakeRex;
let layout: FakeLayout;
let sessions: Array<{ session_id: string; label: string }>;
let app: FastifyInstance;

const at = (...parts: string[]): string => join(root, ...parts);

/** The sessions the fake Rex was asked to make, as it was asked. */
const asked = (): unknown[] => fake.requests.filter((r) => r.method === "session.create").map((r) => r.payload);

function writeList(...lines: string[]): void {
  writeFileSync(foldersFile, `${lines.join("\n")}\n`);
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "oriel-folder-routes-"));
  foldersFile = at("folders");
  for (const folder of ["code/atlas", "code/borealis", "old/atlas"]) mkdirSync(at(folder), { recursive: true });
  writeList("# invented", at("code/atlas"), at("code/borealis"), at("old/atlas"), at("code/gone"));

  fake = new FakeRex();
  layout = new FakeLayout(fake, "s1");
  sessions = [
    { session_id: "s1", label: "borealis" },
    { session_id: "s2", label: "play" },
  ];
  const made = new Map<string, unknown>();
  fake.on("session.bootstrap", () => ({ client_id: "c", attach_all: { sessions }, attached_sessions: [] }));
  fake.on("session.attach", () => ({ client_id: "c", view: layout.view() }));
  fake.on("session.list", () => ({ sessions }));
  fake.on("session.create", (payload) => {
    const { idempotency_key: key, label } = payload as { idempotency_key: string; label?: string };
    const earlier = made.get(key);
    if (earlier) return earlier;
    const id = `s${made.size + 10}`;
    const result = { session_id: id, initial_windows: [{ window_id: `w-${id}`, block_ids: [`b-${id}`] }] };
    made.set(key, result);
    sessions.push({ session_id: id, label: label ?? "quiet-meadow" });
    return result;
  });
  await fake.listen();
  const rex = new RexClient({ socketPath: fake.socketPath, version: TEST_VERSION, backoff: () => 20 });
  const model = new SessionModel(rex);
  rex.start();
  await waitFor(() => model.sessions().length === 2, "the bootstrap");
  app = await buildTestApp({
    config: { ...TEST_CONFIG, foldersFile },
    rex,
    sessions: model,
    status: new StatusModel(rex, model),
  });
});

afterEach(async () => {
  await app.close();
  await fake.stop();
  rmSync(root, { recursive: true, force: true });
});

function list(headers = ownerHeaders()): Promise<LightMyRequestResponse> {
  return app.inject({ method: "GET", url: "/api/folders", headers });
}

function post(url: string, payload: object): Promise<LightMyRequestResponse> {
  return app.inject({ method: "POST", url: `/api/sessions${url}`, headers: ownerHeaders(), payload });
}

describe("the list of folders", () => {
  it("gives each folder with its path as written, whether it is there and its open session", async () => {
    const res = await list();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      folders: [
        { name: "atlas", path: at("code/atlas"), exists: true, taken: false, sessionId: null },
        { name: "borealis", path: at("code/borealis"), exists: true, taken: false, sessionId: "s1" },
        { name: "atlas", path: at("old/atlas"), exists: true, taken: true, sessionId: null },
        { name: "gone", path: at("code/gone"), exists: false, taken: false, sessionId: null },
      ],
    });
  });

  it("gives a session to the first folder of its name only", async () => {
    writeList(at("code/borealis"), at("old/borealis"));
    expect((await list()).json()).toMatchObject({
      folders: [
        { taken: false, sessionId: "s1" },
        { taken: true, sessionId: null },
      ],
    });
  });

  it("is empty without the file, and when the file can't be read", async () => {
    rmSync(foldersFile);
    expect((await list()).json()).toEqual({ folders: [] });
    mkdirSync(foldersFile);
    const res = await list();
    expect([res.statusCode, res.json()]).toEqual([200, { folders: [] }]);
  });

  it("is behind the gate, and answers 503 while Rex is down", async () => {
    expect((await list(cookieOnlyHeaders())).statusCode).toBe(401);
    const down = await buildTestApp();
    const res = await down.inject({ method: "GET", url: "/api/folders", headers: ownerHeaders() });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: "unavailable" });
    await down.close();
  });
});

describe("making a session for a folder", () => {
  it("names it after the folder and starts its one shell there", async () => {
    const res = await post("", { folder: { place: 0, name: "atlas" }, idempotencyKey: KEY });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: "s10", blockId: "b-s10" });
    expect(asked()).toEqual([
      {
        label: "atlas",
        initial_windows: [{ layout: { block: { flavor: SHELL, options: { cwd: at("code/atlas") } } } }],
        idempotency_key: KEY,
      },
    ]);
  });

  it.each([
    ["a place past the end", { place: 9, name: "atlas" }, 404, "folder_not_listed"],
    ["a place that holds another name", { place: 1, name: "atlas" }, 404, "folder_not_listed"],
    ["a path for a name", { place: 0, name: "/etc" }, 404, "folder_not_listed"],
    ["a name that climbs", { place: 0, name: "../atlas" }, 404, "folder_not_listed"],
    ["a folder that is gone", { place: 3, name: "gone" }, 409, "folder_missing"],
    ["a folder with a session", { place: 1, name: "borealis" }, 409, "folder_taken"],
    ["the second folder of a name", { place: 2, name: "atlas" }, 409, "folder_taken"],
  ])("refuses %s", async (_what, folder, status, code) => {
    const res = await post("", { folder, idempotencyKey: KEY });
    expect([res.statusCode, res.json<{ code: string }>().code]).toEqual([status, code]);
    expect(res.body).not.toContain(root);
    expect(asked()).toEqual([]);
  });

  it.each([
    ["a path in the folder's place", { folder: "/etc" }],
    ["a place before the first", { folder: { place: -1, name: "atlas" } }],
    ["half a place", { folder: { place: 0.5, name: "atlas" } }],
    ["a place without a name", { folder: { place: 0 } }],
    ["a name without a place", { folder: { name: "atlas" } }],
    ["a label beside the folder", { folder: { place: 0, name: "atlas" }, label: "mine" }],
  ])("can't read %s", async (_what, body) => {
    const res = await post("", { ...body, idempotencyKey: KEY });
    expect([res.statusCode, res.json<{ code: string }>().code]).toEqual([400, "bad_request"]);
    expect(asked()).toEqual([]);
  });

  it("never uses a path the page sends beside the folder", async () => {
    const folder = { place: 0, name: "atlas", path: "/etc", directory: "/etc", cwd: "/etc" };
    await post("", { folder, cwd: "/etc", idempotencyKey: KEY });
    expect(asked()).toMatchObject([
      { initial_windows: [{ layout: { block: { options: { cwd: at("code/atlas") } } } }] },
    ]);
    expect(JSON.stringify(asked())).not.toContain("/etc");
  });

  it("refuses every folder without the file, and makes a session without a folder as before", async () => {
    rmSync(foldersFile);
    const refused = await post("", { folder: { place: 0, name: "atlas" }, idempotencyKey: KEY });
    expect(refused.json()).toMatchObject({ code: "folder_not_listed" });
    expect((await post("", { label: "atlas", idempotencyKey: KEY })).statusCode).toBe(200);
    expect(asked()).toEqual([
      { label: "atlas", initial_windows: [{ layout: { block: { flavor: SHELL } } }], idempotency_key: KEY },
    ]);
  });

  it("answers the same session for a repeated key, and refuses another key", async () => {
    const folder = { place: 0, name: "atlas" };
    const first = await post("", { folder, idempotencyKey: KEY });
    const again = await post("", { folder, idempotencyKey: KEY });
    expect([again.statusCode, again.json()]).toEqual([200, first.json()]);
    const other = await post("", { folder, idempotencyKey: KEY_2 });
    expect(other.json()).toMatchObject({ code: "folder_taken" });
    expect(sessions.filter((s) => s.label === "atlas")).toHaveLength(1);
  });

  it("makes one session when two pages ask at once", async () => {
    const folder = { place: 0, name: "atlas" };
    const both = await Promise.all([KEY, KEY_2].map((idempotencyKey) => post("", { folder, idempotencyKey })));
    expect(both.map((res) => res.statusCode)).toEqual([200, 409]);
    expect(sessions.filter((s) => s.label === "atlas")).toHaveLength(1);
  });

  it("makes one again once the folder's session is closed, and after a call that failed", async () => {
    const folder = { place: 1, name: "borealis" };
    sessions.splice(0, 1);
    fake.on("session.list", () => new FakeError("internal", "Rex's own sentence", 500));
    const failed = await post("", { folder, idempotencyKey: KEY });
    expect(failed.statusCode).toBe(500);
    expect(failed.body).not.toContain("Rex's own sentence");
    fake.on("session.list", () => ({ sessions }));
    expect((await post("", { folder, idempotencyKey: KEY })).statusCode).toBe(200);
  });
});

describe("a new tab and a new pane", () => {
  const openAll = async (): Promise<void> => {
    expect((await post("/s1/windows", { idempotencyKey: KEY })).json()).toMatchObject({ blockId: "b2" });
    expect((await post("/s1/blocks/b1/split-right", { idempotencyKey: KEY_2 })).json()).toEqual({ blockId: "b3" });
    const down = { idempotencyKey: `${KEY_2}-down` };
    expect((await post("/s1/blocks/b1/split-down", down)).json()).toEqual({ blockId: "b4" });
  };
  const starts = () => ["b2", "b3", "b4"].map((blockId) => layout.startOf(blockId));

  it("start in the folder of their session", async () => {
    await openAll();
    expect(starts()).toEqual([at("code/borealis"), at("code/borealis"), at("code/borealis")]);
  });

  it.each([
    ["a session that no folder is named after", () => writeList(at("code/atlas"))],
    ["a folder that is gone", () => rmSync(at("code/borealis"), { recursive: true })],
    ["no list", () => rmSync(foldersFile)],
    [
      "a list that can't be read",
      () => {
        rmSync(foldersFile);
        mkdirSync(foldersFile);
      },
    ],
  ])("start where Rex starts a shell with %s", async (_what, change) => {
    change();
    await openAll();
    expect(starts()).toEqual([undefined, undefined, undefined]);
  });
});
