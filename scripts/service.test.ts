import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = join(import.meta.dirname, "service.mjs");

let root = "";
let data = "";
let config = "";
let bin = "";
let calls = "";

function unitPath(): string {
  return join(config, "systemd", "user", "oriel.service");
}

const RELEASE_INFO = "release.json";

function release(name: string, marker: string, takesSockets = false): void {
  mkdirSync(join(data, "oriel", name), { recursive: true });
  writeFileSync(join(data, "oriel", name, "marker"), marker);
  if (takesSockets) writeFileSync(join(data, "oriel", name, RELEASE_INFO), '{ "inheritedSockets": true }\n');
}

function marker(name: string): string {
  return readFileSync(join(data, "oriel", name, "marker"), "utf8");
}

function installUnit(): void {
  mkdirSync(join(config, "systemd", "user"), { recursive: true });
  writeFileSync(unitPath(), "stale unit\n");
}

function rollback(): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [script, "rollback"], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      XDG_DATA_HOME: data,
      XDG_CONFIG_HOME: config,
      HOME: root,
      FAKE_SYSTEMCTL_LOG: calls,
    },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

function recordedCalls(): string[] {
  return existsSync(calls) ? readFileSync(calls, "utf8").split("\n").filter(Boolean) : [];
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "oriel-service-"));
  data = join(root, "data");
  config = join(root, "config");
  bin = join(root, "bin");
  calls = join(root, "systemctl.log");
  mkdirSync(bin);
  writeFileSync(join(bin, "systemctl"), '#!/bin/sh\necho "$@" >> "$FAKE_SYSTEMCTL_LOG"\n');
  chmodSync(join(bin, "systemctl"), 0o755);
  writeFileSync(join(bin, "npm"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "npm"), 0o755);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("service rollback", () => {
  it("swaps app and app.prev, rewrites the unit, restarts and shows the status", () => {
    release("app", "new", true);
    release("app.prev", "old", true);
    installUnit();

    const first = rollback();
    expect(first.status).toBe(0);
    expect(marker("app")).toBe("old");
    expect(marker("app.prev")).toBe("new");
    const unit = readFileSync(unitPath(), "utf8");
    expect(unit).toContain(`WorkingDirectory=${join(data, "oriel", "app")}`);
    expect(unit).toContain(`ExecStart=${process.execPath} server/dist/server.js`);
    expect(recordedCalls()).toEqual([
      "--user daemon-reload",
      "--user restart oriel.service",
      "--user status oriel.service --no-pager",
    ]);

    expect(rollback().status).toBe(0);
    expect(marker("app")).toBe("new");
    expect(marker("app.prev")).toBe("old");
  });

  it("refuses when there is no previous release and touches nothing", () => {
    release("app", "new");
    installUnit();

    const result = rollback();
    expect(result.status).toBe(1);
    expect(result.output).toContain("nothing to roll back to");
    expect(marker("app")).toBe("new");
    expect(readFileSync(unitPath(), "utf8")).toBe("stale unit\n");
    expect(recordedCalls()).toEqual([]);
  });

  it("refuses when the unit is not installed and touches nothing", () => {
    release("app", "new");
    release("app.prev", "old");

    const result = rollback();
    expect(result.status).toBe(1);
    expect(result.output).toContain("not installed");
    expect(marker("app")).toBe("new");
    expect(marker("app.prev")).toBe("old");
    expect(existsSync(unitPath())).toBe(false);
    expect(recordedCalls()).toEqual([]);
  });
});

const PORT = "7695";
const RELEASE_FILES = [
  "package.json",
  "package-lock.json",
  ".npmrc",
  "shared/package.json",
  "server/package.json",
  "web/package.json",
];
const BUILD_DIRS = ["shared/dist", "server/dist", "web/dist"];

function socketPath(): string {
  return join(config, "systemd", "user", "oriel.socket");
}

function lines(path: string): string[] {
  return readFileSync(path, "utf8").split("\n");
}

/** A copy of the scripts in a checkout of its own, so build, clean and npm ci never touch the repo. */
function fakeCheckout(): string {
  const checkout = join(root, "checkout");
  mkdirSync(join(checkout, "scripts"), { recursive: true });
  for (const file of readdirSync(import.meta.dirname)) {
    if (file.endsWith(".mjs") || file.startsWith("oriel.")) {
      cpSync(join(import.meta.dirname, file), join(checkout, "scripts", file));
    }
  }
  const template = join(checkout, "scripts", "oriel.service");
  writeFileSync(
    template,
    readFileSync(template, "utf8").replace(/^Environment=ORIEL_PORT=\d+$/m, `Environment=ORIEL_PORT=${PORT}`),
  );
  for (const file of RELEASE_FILES) {
    mkdirSync(dirname(join(checkout, file)), { recursive: true });
    writeFileSync(join(checkout, file), "{}\n");
  }
  for (const folder of BUILD_DIRS) {
    mkdirSync(join(checkout, folder), { recursive: true });
    writeFileSync(join(checkout, folder, "marker"), "built");
  }
  mkdirSync(join(checkout, "server", "vendor", "ghostty-vt"), { recursive: true });
  writeFileSync(join(checkout, "server", "vendor", "ghostty-vt", "ghostty-vt.wasm"), "vendored");
  return checkout;
}

function service(checkout: string, action: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [join(checkout, "scripts", "service.mjs"), action], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      XDG_DATA_HOME: data,
      XDG_CONFIG_HOME: config,
      HOME: root,
      FAKE_SYSTEMCTL_LOG: calls,
    },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

function installSocket(): void {
  installUnit();
  writeFileSync(socketPath(), "stale socket\n");
}

describe("service rollback across socket activation", () => {
  it("refuses, touching nothing, when app.prev predates socket activation", () => {
    release("app", "new", true);
    release("app.prev", "old");
    installUnit();

    const result = rollback();
    expect(result.status).toBe(1);
    expect(result.output).toContain("predates socket activation");
    expect(result.output).toContain("npm run service:update");
    expect(marker("app")).toBe("new");
    expect(marker("app.prev")).toBe("old");
    expect(readFileSync(unitPath(), "utf8")).toBe("stale unit\n");
    expect(recordedCalls()).toEqual([]);
  });
});

describe("service units with a socket", () => {
  it("install writes both units on the configured port and starts the socket before the service", () => {
    const result = service(fakeCheckout(), "install");
    expect(result.status, result.output).toBe(0);

    const unit = lines(unitPath());
    expect(unit).toContain("Requires=oriel.socket");
    expect(unit).toContain("After=oriel.socket");
    expect(unit).toContain(`Environment=ORIEL_PORT=${PORT}`);
    expect(unit).toContain(`WorkingDirectory=${join(data, "oriel", "app")}`);
    const socket = lines(socketPath());
    expect(socket).toContain(`ListenStream=127.0.0.1:${PORT}`);
    expect(socket).toContain(`ListenStream=[::1]:${PORT}`);
    expect(socket).toContain("BindIPv6Only=ipv6-only");
    expect(socket).toContain("Accept=no");
    expect(socket).toContain("WantedBy=sockets.target");
    expect(socket.filter((line) => line.startsWith("ListenStream="))).toHaveLength(2);
    expect(readFileSync(join(data, "oriel", "app", "server", "dist", "marker"), "utf8")).toBe("built");
    const wasm = join(data, "oriel", "app", "server", "vendor", "ghostty-vt", "ghostty-vt.wasm");
    expect(readFileSync(wasm, "utf8")).toBe("vendored");
    expect(JSON.parse(readFileSync(join(data, "oriel", "app", RELEASE_INFO), "utf8"))).toEqual({
      inheritedSockets: true,
    });
    expect(recordedCalls()).toEqual([
      "--user daemon-reload",
      "--user enable --now oriel.socket",
      "--user enable --now oriel.service",
      "--user status oriel.socket oriel.service --no-pager",
    ]);
  });

  it("update on an install without a socket stops the service, starts the socket, then the service", () => {
    release("app", "old");
    installUnit();

    const result = service(fakeCheckout(), "update");
    expect(result.status, result.output).toBe(0);
    expect(marker("app.prev")).toBe("old");
    expect(lines(socketPath())).toContain(`ListenStream=[::1]:${PORT}`);
    expect(lines(unitPath())).toContain("Requires=oriel.socket");
    expect(recordedCalls()).toEqual([
      "--user daemon-reload",
      "--user stop oriel.service",
      "--user enable --now oriel.socket",
      "--user start oriel.service",
      "--user status oriel.socket oriel.service --no-pager",
    ]);
  });

  it("update with the socket installed rewrites both units and restarts the service alone", () => {
    release("app", "old");
    installSocket();

    const result = service(fakeCheckout(), "update");
    expect(result.status, result.output).toBe(0);
    expect(lines(socketPath())).toContain(`ListenStream=127.0.0.1:${PORT}`);
    expect(recordedCalls()).toEqual([
      "--user daemon-reload",
      "--user restart oriel.service",
      "--user status oriel.socket oriel.service --no-pager",
    ]);
  });

  it("remove stops and disables both units in one call and deletes both unit files and the releases", () => {
    release("app", "new");
    release("app.prev", "old");
    installSocket();

    const result = service(fakeCheckout(), "remove");
    expect(result.status, result.output).toBe(0);
    expect(existsSync(unitPath())).toBe(false);
    expect(existsSync(socketPath())).toBe(false);
    expect(existsSync(join(data, "oriel", "app"))).toBe(false);
    expect(existsSync(join(data, "oriel", "app.prev"))).toBe(false);
    expect(recordedCalls()).toEqual(["--user disable --now oriel.socket oriel.service", "--user daemon-reload"]);
  });

  it("remove on an install without a socket disables the service alone", () => {
    release("app", "new");
    installUnit();

    expect(service(fakeCheckout(), "remove").status).toBe(0);
    expect(existsSync(unitPath())).toBe(false);
    expect(recordedCalls()).toEqual(["--user disable --now oriel.service", "--user daemon-reload"]);
  });
});
