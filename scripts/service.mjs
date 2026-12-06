import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const UNIT = "oriel.service";
const checkout = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const unitDir = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd", "user");
const unitPath = join(unitDir, UNIT);

function step(text) {
  console.log(`\n==> ${text}`);
}

function run(command, args) {
  console.log(`    $ ${[command, ...args].join(" ")}`);
  execFileSync(command, args, { stdio: "inherit", cwd: checkout });
}

function systemctl(...args) {
  run("systemctl", ["--user", ...args]);
}

function build() {
  step("Building the page and the server");
  run("npm", ["run", "build"]);
}

function writeUnit() {
  step(`Writing ${unitPath} with this checkout's path filled in`);
  const template = readFileSync(join(checkout, "scripts", UNIT), "utf8");
  const unit = template.replaceAll("@CHECKOUT@", checkout).replaceAll("@NODE@", process.execPath);
  mkdirSync(unitDir, { recursive: true });
  writeFileSync(unitPath, unit);
}

const actions = {
  install() {
    build();
    writeUnit();
    step("Reloading systemd and enabling the service");
    systemctl("daemon-reload");
    systemctl("enable", "--now", UNIT);
    step("Status");
    systemctl("status", UNIT, "--no-pager");
  },
  update() {
    build();
    step("Restarting the service");
    systemctl("restart", UNIT);
    systemctl("status", UNIT, "--no-pager");
  },
  remove() {
    step("Stopping and disabling the service");
    systemctl("disable", "--now", UNIT);
    if (existsSync(unitPath)) {
      step(`Removing ${unitPath}`);
      rmSync(unitPath);
    }
    systemctl("daemon-reload");
  },
};

const action = actions[process.argv[2] ?? ""];
if (action === undefined) {
  console.error(`usage: node scripts/service.mjs ${Object.keys(actions).join("|")}`);
  process.exit(2);
}
action();
