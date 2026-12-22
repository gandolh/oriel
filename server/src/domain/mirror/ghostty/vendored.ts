import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { errorMessage } from "../../../lib/errors.js";
import { Ghostty, type GhosttyModule } from "./binding.js";

const manifestSchema = z.object({
  file: z.string().regex(/^[\w.-]+\.wasm$/),
  source: z.string().regex(/^[0-9a-f]{40}$/),
  zig: z.string().min(1),
  patches: z.array(z.string().min(1)),
  commit: z.string().min(1),
  version: z.string().min(1),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/** The vendored wasm is missing, unreadable, or not the build its manifest names: the server must not start. */
export class GhosttyVendorError extends Error {}

/** `server/vendor/ghostty-vt/`, from this file in `server/src` or its build in `server/dist`. */
export function vendoredGhosttyDir(moduleUrl: string = import.meta.url): string {
  return fileURLToPath(new URL("../../../../vendor/ghostty-vt/", moduleUrl));
}

function read(path: string): Buffer {
  try {
    return readFileSync(path);
  } catch (err) {
    throw new GhosttyVendorError(`cannot read ${path}: ${errorMessage(err)}`);
  }
}

/**
 * Reads the vendored ghostty-vt.wasm and refuses it unless its size and sha256, then the version and commit the
 * compiled module reports, are the manifest's. The module is compiled once here and instantiated per terminal block.
 */
export function loadVendoredGhostty(dir: string = vendoredGhosttyDir()): GhosttyModule {
  const manifestPath = join(dir, "manifest.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(read(manifestPath).toString("utf8"));
  } catch (err) {
    if (err instanceof GhosttyVendorError) throw err;
    throw new GhosttyVendorError(`${manifestPath} is not JSON: ${errorMessage(err)}`);
  }
  const result = manifestSchema.safeParse(parsed);
  if (!result.success) throw new GhosttyVendorError(`${manifestPath} is not a ghostty-vt manifest`);
  const manifest = result.data;
  const path = join(dir, manifest.file);
  const bytes = read(path);
  if (bytes.length !== manifest.bytes) {
    throw new GhosttyVendorError(`${path} is ${bytes.length} bytes; the manifest says ${manifest.bytes}`);
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== manifest.sha256) {
    throw new GhosttyVendorError(`${path} has sha256 ${sha256}; the manifest says ${manifest.sha256}`);
  }
  let module: WebAssembly.Module;
  let version: string;
  let commit: string;
  try {
    module = new WebAssembly.Module(new Uint8Array(bytes));
    const ghostty = new Ghostty(module);
    version = ghostty.version();
    commit = ghostty.typeJson().commit;
  } catch (err) {
    throw new GhosttyVendorError(`${path} could not be loaded: ${errorMessage(err)}`);
  }
  if (version !== manifest.version) {
    throw new GhosttyVendorError(`${path} reports version ${version}; the manifest says ${manifest.version}`);
  }
  if (commit !== manifest.commit) {
    throw new GhosttyVendorError(`${path} reports commit ${commit}; the manifest says ${manifest.commit}`);
  }
  return { module, version, commit };
}
