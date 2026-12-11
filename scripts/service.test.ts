import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

function release(name: string, marker: string): void {
  mkdirSync(join(data, "oriel", name), { recursive: true });
  writeFileSync(join(data, "oriel", name, "marker"), marker);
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
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("service rollback", () => {
  it("swaps app and app.prev, rewrites the unit, restarts and shows the status", () => {
    release("app", "new");
    release("app.prev", "old");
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
