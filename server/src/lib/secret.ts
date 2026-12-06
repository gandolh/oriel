import { randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const SECRET_BYTES = 32;
const MIN_SECRET_LENGTH = 32;
const FOLDER_MODE = 0o700;
const FILE_MODE = 0o600;
const OTHERS = 0o077;

export class SecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretError";
  }
}

function isMissing(err: unknown): boolean {
  return err instanceof Error && "code" in err && err.code === "ENOENT";
}

function create(path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: FOLDER_MODE });
  try {
    writeFileSync(path, `${randomBytes(SECRET_BYTES).toString("base64url")}\n`, { flag: "wx", mode: FILE_MODE });
  } catch (err) {
    if (!(err instanceof Error && "code" in err && err.code === "EEXIST")) throw err;
  }
}

function read(path: string): string {
  const fd = openSync(path, constants.O_RDONLY);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new SecretError(`${path} is not a regular file.`);
    if ((stat.mode & OTHERS) !== 0) {
      throw new SecretError(`${path} can be read by other users. Run: chmod 600 ${path}`);
    }
    if (typeof process.getuid === "function" && stat.uid !== process.getuid()) {
      throw new SecretError(`${path} belongs to another user.`);
    }
    return readFileSync(fd, "utf8").trim();
  } finally {
    closeSync(fd);
  }
}

export function loadSecret(path: string): string {
  let secret: string;
  try {
    secret = read(path);
  } catch (err) {
    if (!isMissing(err)) throw err;
    create(path);
    secret = read(path);
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new SecretError(`${path} holds too short a secret. Delete it and restart Oriel to make a new one.`);
  }
  return secret;
}
