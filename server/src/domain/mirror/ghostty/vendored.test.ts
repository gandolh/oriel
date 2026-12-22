import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GhosttyVendorError, loadVendoredGhostty, vendoredGhosttyDir } from "./vendored.js";

let copies: string[] = [];

afterEach(() => {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
  copies = [];
});

/** A copy of the vendored folder whose manifest or wasm a test then changes. */
function copyOfVendor(): string {
  const dir = mkdtempSync(join(tmpdir(), "oriel-ghostty-"));
  copies.push(dir);
  cpSync(vendoredGhosttyDir(), dir, { recursive: true });
  return dir;
}

function editManifest(dir: string, change: Record<string, unknown>): void {
  const path = join(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  writeFileSync(path, JSON.stringify({ ...manifest, ...change }));
}

describe("the vendored ghostty-vt.wasm", () => {
  it("loads the build the manifest names", () => {
    const ghostty = loadVendoredGhostty();
    expect(ghostty.version).toBe("1.1.1-dev+5d1dc62.kitty");
    expect(ghostty.commit).toBe("5d1dc62.kitty");
    expect(ghostty.module).toBeInstanceOf(WebAssembly.Module);
  });

  it("is found beside the built server as beside its source", () => {
    expect(vendoredGhosttyDir("file:///opt/my%20checkout/server/dist/domain/mirror/ghostty/vendored.js")).toBe(
      "/opt/my checkout/server/vendor/ghostty-vt/",
    );
    expect(vendoredGhosttyDir("file:///opt/oriel/server/src/domain/mirror/ghostty/vendored.ts")).toBe(
      "/opt/oriel/server/vendor/ghostty-vt/",
    );
  });

  it("refuses a wasm whose sha256 isn't the manifest's", () => {
    const dir = copyOfVendor();
    const wasm = readFileSync(join(dir, "ghostty-vt.wasm"));
    wasm[1000] = (wasm[1000] ?? 0) ^ 0xff;
    writeFileSync(join(dir, "ghostty-vt.wasm"), wasm);
    expect(() => loadVendoredGhostty(dir)).toThrow(GhosttyVendorError);
    expect(() => loadVendoredGhostty(dir)).toThrow(/sha256 [0-9a-f]{64}; the manifest says 556ba618/);
  });

  it("refuses a wasm whose version isn't the manifest's, though its hash is", () => {
    const dir = copyOfVendor();
    editManifest(dir, { version: "1.1.0" });
    expect(() => loadVendoredGhostty(dir)).toThrow(
      /reports version 1\.1\.1-dev\+5d1dc62\.kitty; the manifest says 1\.1\.0/,
    );
  });

  it("refuses a wasm whose commit isn't the manifest's", () => {
    const dir = copyOfVendor();
    editManifest(dir, { commit: "0000000" });
    expect(() => loadVendoredGhostty(dir)).toThrow(/reports commit 5d1dc62\.kitty; the manifest says 0000000/);
  });

  it("refuses a folder with no manifest, or a wasm of another size", () => {
    const missing = copyOfVendor();
    rmSync(join(missing, "manifest.json"));
    expect(() => loadVendoredGhostty(missing)).toThrow(GhosttyVendorError);
    const shorter = copyOfVendor();
    editManifest(shorter, { bytes: 1_775_128 });
    expect(() => loadVendoredGhostty(shorter)).toThrow(/is 1775129 bytes; the manifest says 1775128/);
  });
});
