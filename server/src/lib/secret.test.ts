import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadSecret, SecretError } from "./secret.js";

const folders: string[] = [];
function temp(): string {
  const folder = mkdtempSync(join(tmpdir(), "oriel-secret-"));
  folders.push(folder);
  return folder;
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("loadSecret", () => {
  it("creates the folder 0700 and the file 0600 with 32 random bytes, base64url", () => {
    const path = join(temp(), "config", "oriel", "secret");
    const secret = loadSecret(path);
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(path, "..")).mode & 0o777).toBe(0o700);
    expect(readFileSync(path, "utf8").trim()).toBe(secret);
  });

  it("reuses the file when it is there", () => {
    const path = join(temp(), "secret");
    const first = loadSecret(path);
    expect(loadSecret(path)).toBe(first);
  });

  it("makes a new secret once the file is deleted", () => {
    const path = join(temp(), "secret");
    const first = loadSecret(path);
    rmSync(path);
    expect(loadSecret(path)).not.toBe(first);
  });

  it("refuses a file that others can read", () => {
    const path = join(temp(), "secret");
    writeFileSync(path, "x".repeat(43), { mode: 0o600 });
    for (const mode of [0o640, 0o604, 0o660, 0o644]) {
      chmodSync(path, mode);
      expect(() => loadSecret(path)).toThrow(SecretError);
    }
  });

  it("refuses a secret that is too short", () => {
    const path = join(temp(), "secret");
    writeFileSync(path, "short\n", { mode: 0o600 });
    expect(() => loadSecret(path)).toThrow(/too short/);
  });

  it("never puts the secret in an error", () => {
    const path = join(temp(), "secret");
    writeFileSync(path, "s3cretvalue".repeat(5), { mode: 0o644 });
    chmodSync(path, 0o644);
    let message = "";
    try {
      loadSecret(path);
    } catch (err) {
      message = err instanceof Error ? err.message : "";
    }
    expect(message).toContain("can be read by other users");
    expect(message).not.toContain("s3cretvalue");
  });
});
