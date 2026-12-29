import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFolders } from "./folders.js";

let root: string;
let file: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "oriel-folders-"));
  file = join(root, "folders");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function listed(...lines: string[]) {
  writeFileSync(file, lines.join("\n"));
  return readFolders(file, "/home/ana");
}

describe("readFolders", () => {
  it("takes a path from the root and a path from the home, each named after its last part", async () => {
    expect(await listed("/srv/borealis", "~/code/atlas", "")).toEqual([
      { name: "borealis", path: "/srv/borealis", directory: "/srv/borealis", exists: false, taken: false },
      { name: "atlas", path: "~/code/atlas", directory: "/home/ana/code/atlas", exists: false, taken: false },
    ]);
  });

  it("skips empty lines and comments", async () => {
    const folders = await listed("# my folders", "", "   ", "  # ~/code/old", "~/code/atlas", "#~/code/borealis");
    expect(folders.map((folder) => folder.path)).toEqual(["~/code/atlas"]);
  });

  it("reads a line without the spaces and the carriage return around it, and a name without the last slash", async () => {
    const folders = await listed("  ~/code/atlas/ \r", "/srv/two words\r");
    expect(folders.map(({ name, directory }) => [name, directory])).toEqual([
      ["atlas", "/home/ana/code/atlas"],
      ["two words", "/srv/two words"],
    ]);
  });

  it.each([
    "code/atlas",
    "./atlas",
    "../atlas",
    "atlas",
    "~ana/atlas",
    "$HOME/atlas",
    "~/../ben/atlas",
    "~/code/..",
    "/srv/../etc",
    "/srv/./atlas",
    "~/code/.",
    "~",
    "~/",
    "/",
    "//",
  ])("skips %s, which isn't a plain path from the root or the home", async (line) => {
    expect(await listed(line, "/srv/borealis")).toMatchObject([{ path: "/srv/borealis" }]);
  });

  it("keeps a name that only begins with dots", async () => {
    expect(await listed("~/.dotfiles", "~/..atlas")).toMatchObject([{ name: ".dotfiles" }, { name: "..atlas" }]);
  });

  it("tells a folder that is there from one that is gone and from a file", async () => {
    mkdirSync(join(root, "atlas"));
    writeFileSync(join(root, "notes"), "");
    const folders = await listed(join(root, "atlas"), join(root, "gone"), join(root, "notes"), "/srv/a\0b");
    expect(folders.map((folder) => folder.exists)).toEqual([true, false, false, false]);
  });

  it("marks every later folder of the same name as taken, also when the first is gone", async () => {
    mkdirSync(join(root, "old", "atlas"), { recursive: true });
    const folders = await listed("~/code/atlas", "~/code/borealis", join(root, "old", "atlas"), "~/code/atlas");
    expect(folders.map((folder) => folder.taken)).toEqual([false, false, true, true]);
  });

  it("answers an empty list for a missing file and reads the file again each time", async () => {
    expect(await readFolders(file, "/home/ana")).toEqual([]);
    expect(await listed("~/code/atlas")).toHaveLength(1);
    expect(await listed("~/code/atlas", "~/code/borealis")).toHaveLength(2);
  });
});
