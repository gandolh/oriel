// Bundles each candidate's page with the repo's esbuild, resolving the candidates' packages from the scratch folders
// they were installed in (never this repo's node_modules, except xterm.js, which the page already has). Writes to
// the folder given and prints each file's size, raw and gzipped. See README.md beside it.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

const { values } = parseArgs({
  options: { out: { type: "string" }, wterm: { type: "string" }, "ghostty-web": { type: "string" }, "ghostty-web-next": { type: "string" } },
});
if (!values.out || !values.wterm || !values["ghostty-web"]) {
  throw new Error("usage: bundle.mjs --out <folder> --wterm <its node_modules> --ghostty-web <its node_modules> [--ghostty-web-next <its node_modules>]");
}
const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const repo = here("../../../");
const { build } = createRequire(join(repo, "package.json"))("esbuild");

// Each page: its source file and where its packages are. ghostty-web's `next` build, if given, is the same page.
const entries = {
  wterm: ["wterm.mjs", [values.wterm]],
  "ghostty-web": ["ghostty-web.mjs", [values["ghostty-web"]]],
  ...(values["ghostty-web-next"] ? { "ghostty-web-next": ["ghostty-web.mjs", [values["ghostty-web-next"]]] } : {}),
  own: ["own.mjs", []],
  "xterm-layer": ["xterm-layer.mjs", [join(repo, "node_modules")]],
};

export async function bundle() {
  rmSync(values.out, { recursive: true, force: true });
  for (const [name, [entry, nodePaths]] of Object.entries(entries)) {
    await build({
      entryPoints: { [name]: here(entry) },
      bundle: true,
      format: "esm",
      splitting: true,
      minify: true,
      platform: "browser",
      target: "es2022",
      nodePaths,
      outdir: join(values.out, name),
      logLevel: "warning",
    });
  }
  // The layer's own share of candidate 4: the same page with xterm.js left out, and the harness alone.
  for (const [name, entry, external] of [
    ["layer-only", "xterm-layer.mjs", ["@xterm/xterm", "@xterm/xterm/css/xterm.css"]],
    ["harness-only", "harness.mjs", []],
  ]) {
    await build({
      entryPoints: { [name]: here(entry) },
      bundle: true,
      format: "esm",
      minify: true,
      platform: "browser",
      target: "es2022",
      external,
      outdir: join(values.out, name),
      logLevel: "warning",
    });
  }
  const sizes = {};
  for (const name of [...Object.keys(entries), "layer-only", "harness-only"]) {
    for (const file of readdirSync(join(values.out, name))) {
      const body = readFileSync(join(values.out, name, file));
      sizes[`${name}/${file}`] = { raw: body.length, gzip: gzipSync(body, { level: 9 }).length };
    }
  }
  return sizes;
}

const sizes = await bundle();
for (const [file, size] of Object.entries(sizes)) console.log(`${file} raw=${size.raw} gz=${size.gzip}`);
