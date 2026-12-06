import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const UNIT = "oriel.service";
const checkout = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const unitDir = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd", "user");
const unitPath = join(unitDir, UNIT);
const releases = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "oriel");
const live = join(releases, "app");
const next = join(releases, "app.next");
const previous = join(releases, "app.prev");

const RELEASE_FILES = [
  "package.json",
  "package-lock.json",
  ".npmrc",
  "shared/package.json",
  "server/package.json",
  "web/package.json",
];
const RELEASE_DIRS = ["shared/dist", "server/dist", "web/dist"];

function step(text) {
  console.log(`\n==> ${text}`);
}

function run(command, args, cwd = checkout) {
  console.log(`    $ ${[command, ...args].join(" ")}`);
  execFileSync(command, args, { stdio: "inherit", cwd });
}

function systemctl(...args) {
  run("systemctl", ["--user", ...args]);
}

function build() {
  step("Building the page and the server in the checkout, from empty dist folders");
  run("npm", ["run", "clean"]);
  run("npm", ["run", "build"]);
}

function stage() {
  step(`Staging the release in ${next}`);
  rmSync(next, { recursive: true, force: true });
  for (const file of RELEASE_FILES) {
    mkdirSync(dirname(join(next, file)), { recursive: true });
    cpSync(join(checkout, file), join(next, file));
  }
  for (const folder of RELEASE_DIRS) cpSync(join(checkout, folder), join(next, folder), { recursive: true });
  run(
    "npm",
    ["ci", "--omit=dev", "--ignore-scripts", "--workspace", "@oriel/server", "--include-workspace-root=false"],
    next,
  );
}

function swap() {
  step(`Making it the live release in ${live} (the one before stays in ${previous})`);
  rmSync(previous, { recursive: true, force: true });
  if (existsSync(live)) renameSync(live, previous);
  renameSync(next, live);
}

function writeUnit() {
  step(`Writing ${unitPath} for ${live} and ${process.execPath}`);
  const template = readFileSync(join(checkout, "scripts", UNIT), "utf8");
  const unit = template.replaceAll("@APP@", live).replaceAll("@NODE@", process.execPath);
  mkdirSync(unitDir, { recursive: true });
  writeFileSync(unitPath, unit);
  systemctl("daemon-reload");
}

const actions = {
  install() {
    build();
    stage();
    swap();
    writeUnit();
    step("Enabling and starting the service");
    systemctl("enable", "--now", UNIT);
    systemctl("status", UNIT, "--no-pager");
    console.log("\nSign in with: npm run link");
  },
  update() {
    build();
    stage();
    swap();
    writeUnit();
    step("Restarting the service");
    systemctl("restart", UNIT);
    systemctl("status", UNIT, "--no-pager");
    console.log("\nSign in with: npm run link");
  },
  remove() {
    step("Stopping and disabling the service");
    systemctl("disable", "--now", UNIT);
    if (existsSync(unitPath)) {
      step(`Removing ${unitPath}`);
      rmSync(unitPath);
    }
    systemctl("daemon-reload");
    step(`Removing the releases in ${releases}`);
    for (const folder of [live, next, previous]) rmSync(folder, { recursive: true, force: true });
  },
};

const action = actions[process.argv[2] ?? ""];
if (action === undefined) {
  console.error(`usage: node scripts/service.mjs ${Object.keys(actions).join("|")}`);
  process.exit(2);
}
action();
