import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

/** A line of the owner's list of folders. A session belongs to the folder whose name is its label. */
export interface Folder {
  /** The last part of the path. */
  name: string;
  /** The path as the file has it. */
  path: string;
  /** The path from the root, for a shell to start in. */
  directory: string;
  /** Whether a folder is there now. */
  exists: boolean;
  /** An earlier line has the same name, so a session of that name is that line's. */
  taken: boolean;
}

async function linesOf(file: string): Promise<string[]> {
  try {
    return (await readFile(file, "utf8")).split("\n");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    throw err;
  }
}

async function isFolder(directory: string): Promise<boolean> {
  try {
    return (await stat(directory)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Reads the list: one path a line, from the root or beginning with `~/`. Every other line is skipped: an empty one, a
 * comment, a relative path, and a path with `.` or `..` in it, which would name another folder than its last part says.
 */
export async function readFolders(file: string, home: string): Promise<Folder[]> {
  const folders: Folder[] = [];
  for (const line of await linesOf(file)) {
    const path = line.trim();
    const root = path.startsWith("~/") ? home : "/";
    if (root === "/" && !path.startsWith("/")) continue;
    const parts = path
      .split("/")
      .slice(1)
      .filter((part) => part !== "");
    const name = parts.at(-1);
    if (name === undefined || parts.includes(".") || parts.includes("..")) continue;
    const directory = join(root, ...parts);
    const taken = folders.some((folder) => folder.name === name);
    folders.push({ name, path, directory, exists: await isFolder(directory), taken });
  }
  return folders;
}
