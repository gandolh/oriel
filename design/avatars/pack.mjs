import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const out = join(root, "web", "src", "features", "avatars", "sprites.generated.ts");

const palette = JSON.parse(readFileSync(join(here, "palette.json"), "utf8"));
const bodyRamp = [8, 9, 10];
const tints = {
  terracotta: [palette[8], palette[9], palette[10]],
  amber: ["#8A5A14", "#D9922B", "#F5C97A"],
  blue: ["#1F4E7A", "#3F86C0", "#8EC1E8"],
  green: ["#2F6B3A", "#4FA05A", "#9AD79E"],
};

const characterSets = [
  ["idle", ["idle", "idle2"]],
  ["move", ["move1", "move2", "move3", "move4"]],
  ["held", ["held1", "held2"]],
  ["land", ["land"]],
];
const markSets = [
  ["think-check", ["think1", "think2", "think3", "check"]],
  ["other", ["alert", "ask", "key", "error", "sleep1", "sleep2", "heart"]],
];

function parse(file) {
  const keys = new Map();
  const frames = new Map();
  let current = null;
  let inPalette = false;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line === "PALETTE") inPalette = true;
    else if (line.startsWith("FRAME ")) {
      inPalette = false;
      current = [];
      frames.set(line.slice(6).trim(), current);
    } else if (inPalette && line !== "") {
      const [key, value] = line.split(/\s+/);
      keys.set(key, value === "transparent" ? -1 : palette.indexOf(value.toUpperCase()));
    } else if (current && line !== "") current.push(line);
  }
  return { keys, frames };
}

function load(dir, sets, size) {
  const result = {};
  for (const [file, names] of sets) {
    const { keys, frames } = parse(join(here, dir, `${file}.grid.txt`));
    for (const name of names) {
      const rows = frames.get(name);
      if (!rows) throw new Error(`${dir}/${file}.grid.txt has no frame ${name}`);
      if (rows.length !== size) throw new Error(`${dir} ${name}: ${rows.length} rows, expected ${size}`);
      result[name] = rows.map((row) => {
        if (row.length !== size) throw new Error(`${dir} ${name}: a row of ${row.length}, expected ${size}`);
        return [...row].map((key) => {
          const index = keys.get(key);
          if (index === undefined || (index === -1 && key !== ".")) throw new Error(`${dir} ${name}: key ${key}`);
          return index;
        });
      });
    }
  }
  return result;
}

const characters = {};
for (const name of ["walker", "hopper", "flyer"]) characters[name] = load(name, characterSets, 24);
const marks = load("marks", markSets, 12);

const source = `// Written by design/avatars/pack.mjs from the grids in design/avatars/. Do not edit by hand.
// Frames are rows of palette indexes; -1 is transparent.

export const PALETTE = ${JSON.stringify(palette)} as const;

export const BODY_RAMP = ${JSON.stringify(bodyRamp)} as const;

export const TINTS = ${JSON.stringify(tints)} as const;

export const CHARACTERS = ${JSON.stringify(characters)} as const;

export const MARKS = ${JSON.stringify(marks)} as const;
`;
writeFileSync(out, source);
const prettier = join(root, "node_modules", ".bin", "prettier");
execFileSync(prettier, ["--write", out], { stdio: "inherit" });
