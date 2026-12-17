import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { BUILD_DIRS, checkout } from "./build-dirs.mjs";

const UNIT = "oriel.service";
const SOCKET = "oriel.socket";
const unitDir = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd", "user");
const unitPath = join(unitDir, UNIT);
const socketPath = join(unitDir, SOCKET);
const releases = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "oriel");
const live = join(releases, "app");
const next = join(releases, "app.next");
const previous = join(releases, "app.prev");
const swapping = join(releases, "app.swap");
// Written into every release this script stages: a release without it binds the port itself.
const RELEASE_INFO = "release.json";

const RELEASE_FILES = [
  "package.json",
  "package-lock.json",
  ".npmrc",
  "shared/package.json",
  "server/package.json",
  "web/package.json",
];
// Source folders a release needs beside the build output: the wasm the server checks when it starts.
const RELEASE_DIRS = ["server/vendor"];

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
  for (const folder of [...BUILD_DIRS, ...RELEASE_DIRS]) {
    cpSync(join(checkout, folder), join(next, folder), { recursive: true });
  }
  writeFileSync(join(next, RELEASE_INFO), `${JSON.stringify({ inheritedSockets: true })}\n`);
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

function template(name) {
  return readFileSync(join(checkout, "scripts", name), "utf8");
}

function writeUnits() {
  const unit = template(UNIT).replaceAll("@APP@", live).replaceAll("@NODE@", process.execPath);
  const port = /^Environment=ORIEL_PORT=(\d+)$/m.exec(unit)?.[1];
  if (port === undefined) throw new Error(`scripts/${UNIT} sets no ORIEL_PORT, so ${SOCKET} has no port to hold`);
  step(`Writing ${unitPath} for ${live} and ${process.execPath}, and ${socketPath} for port ${port}`);
  mkdirSync(unitDir, { recursive: true });
  writeFileSync(unitPath, unit);
  writeFileSync(socketPath, template(SOCKET).replaceAll("@PORT@", port));
  systemctl("daemon-reload");
}

function takesInheritedSockets(release) {
  try {
    return JSON.parse(readFileSync(join(release, RELEASE_INFO), "utf8")).inheritedSockets === true;
  } catch {
    return false;
  }
}

function refuse(reason) {
  console.error(`Cannot roll back: ${reason}. Nothing was changed.`);
  process.exit(1);
}

const actions = {
  install() {
    build();
    stage();
    swap();
    writeUnits();
    step("Enabling and starting the socket, then the service");
    systemctl("enable", "--now", SOCKET);
    systemctl("enable", "--now", UNIT);
    systemctl("status", SOCKET, UNIT, "--no-pager");
    console.log("\nSign in with: npm run link");
  },
  update() {
    const hadSocket = existsSync(socketPath);
    build();
    stage();
    swap();
    writeUnits();
    if (hadSocket) {
      step("Restarting the service (the socket holds the port meanwhile)");
      systemctl("restart", UNIT);
    } else {
      step("Moving the service onto the socket: stopping it, starting the socket, then the service");
      systemctl("stop", UNIT);
      systemctl("enable", "--now", SOCKET);
      systemctl("start", UNIT);
    }
    systemctl("status", SOCKET, UNIT, "--no-pager");
    console.log("\nSign in with: npm run link");
  },
  rollback() {
    if (!existsSync(unitPath)) refuse(`${UNIT} is not installed (run npm run service:install first)`);
    if (!existsSync(previous)) refuse(`${previous} is missing, so there is nothing to roll back to`);
    if (!takesInheritedSockets(previous)) {
      refuse(
        `${previous} predates socket activation: it would bind the port itself and fail to start while ${SOCKET} ` +
          "holds it. Run npm run service:update once more; after that, service:rollback goes back to the release " +
          "live now",
      );
    }
    step(`Swapping ${live} and ${previous}`);
    rmSync(swapping, { recursive: true, force: true });
    if (existsSync(live)) renameSync(live, swapping);
    renameSync(previous, live);
    if (existsSync(swapping)) renameSync(swapping, previous);
    writeUnits();
    step("Restarting the service");
    systemctl("restart", UNIT);
    systemctl("status", UNIT, "--no-pager");
  },
  remove() {
    const units = existsSync(socketPath) ? [SOCKET, UNIT] : [UNIT];
    step(`Stopping and disabling ${units.join(" and ")}`);
    systemctl("disable", "--now", ...units);
    for (const path of [socketPath, unitPath]) {
      if (existsSync(path)) {
        step(`Removing ${path}`);
        rmSync(path);
      }
    }
    systemctl("daemon-reload");
    step(`Removing the releases in ${releases}`);
    for (const folder of [live, next, previous, swapping]) rmSync(folder, { recursive: true, force: true });
  },
};

const action = actions[process.argv[2] ?? ""];
if (action === undefined) {
  console.error(`usage: node scripts/service.mjs ${Object.keys(actions).join("|")}`);
  process.exit(2);
}
action();
