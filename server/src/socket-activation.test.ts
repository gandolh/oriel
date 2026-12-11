import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { KEY_PROTOCOL_PREFIX, VIEWER_PROTOCOL } from "@oriel/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createCredentials } from "./lib/credentials.js";
import { TEST_SECRET } from "./testing/buildTestApp.js";
import { freePort } from "./testing/listenTestApp.js";

const repo = join(import.meta.dirname, "..", "..");
const serverEntry = join(repo, "server", "dist", "server.js");
const STARTUP_MS = 20_000;
const ACTIVATOR = "systemd-socket-activate";
const hasActivator = (process.env["PATH"] ?? "")
  .split(delimiter)
  .some((dir) => dir !== "" && existsSync(join(dir, ACTIVATOR)));

interface Activated {
  child: ChildProcess;
  exited: Promise<number | null>;
  output(): string;
}

let folder = "";
const started: Activated[] = [];

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Starts the built server the way systemd does: the sockets are bound first, and the server runs on the first
 * connection. Resolves once every socket is bound, so a connection never races the bind.
 */
async function activate(addresses: string[], port: number): Promise<Activated> {
  const settings = {
    ORIEL_PORT: String(port),
    ORIEL_SECRET_FILE: join(folder, "secret"),
    REX_SOCKET: join(folder, "rex.sock"),
    XDG_RUNTIME_DIR: folder,
    XDG_CONFIG_HOME: join(folder, "config"),
  };
  const args = [
    ...addresses.map((address) => `--listen=${address}`),
    ...Object.entries(settings).map(([name, value]) => `--setenv=${name}=${value}`),
    process.execPath,
    serverEntry,
  ];
  const child = spawn("systemd-socket-activate", args, {
    cwd: folder,
    env: { PATH: process.env["PATH"] ?? "", HOME: folder },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")));
  child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")));
  const exited = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));
  const server = { child, exited, output: () => output };
  started.push(server);
  const deadline = Date.now() + STARTUP_MS;
  while (output.split("Listening on ").length <= addresses.length) {
    if (Date.now() > deadline || child.exitCode !== null) throw new Error(`the sockets were not bound:\n${output}`);
    await wait(20);
  }
  return server;
}

async function health(base: string, server: Activated): Promise<number> {
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(STARTUP_MS) });
    return res.status;
  } catch (err) {
    throw new Error(`no answer from ${base}: ${String(err)}\n${server.output()}`, { cause: err });
  }
}

function upgrade(host: string, port: number): Promise<string> {
  const credentials = createCredentials(TEST_SECRET, port);
  const page = `oriel.localhost:${port}`;
  const socket = new WebSocket(
    `ws://${host}:${port}/api/sessions/s1/blocks/b1/view`,
    [VIEWER_PROTOCOL, `${KEY_PROTOCOL_PREFIX}${credentials.key}`],
    {
      headers: { host: page, origin: `http://${page}`, cookie: credentials.signInCookie().split(";")[0] ?? "" },
      perMessageDeflate: false,
    },
  );
  return new Promise((resolve, reject) => {
    socket.once("open", () => {
      resolve(socket.protocol);
      socket.terminate();
    });
    socket.once("unexpected-response", (_request, response) => {
      reject(new Error(`the upgrade was answered with ${String(response.statusCode)}`));
    });
    socket.once("error", reject);
  });
}

describe.skipIf(!hasActivator)(`the server under socket activation (skipped without ${ACTIVATOR} on PATH)`, () => {
  beforeAll(() => {
    execFileSync(process.execPath, [join(repo, "node_modules", "typescript", "bin", "tsc"), "-b", "server"], {
      cwd: repo,
      stdio: "pipe",
    });
    folder = mkdtempSync(join(tmpdir(), "oriel-activation-"));
    writeFileSync(join(folder, "secret"), TEST_SECRET, { mode: 0o600 });
  }, 120_000);

  afterEach(async () => {
    for (const server of started.splice(0)) {
      if (server.child.exitCode === null && server.child.signalCode === null) server.child.kill("SIGTERM");
      const stopped = await Promise.race([server.exited.then(() => true), wait(5_000).then(() => false)]);
      if (!stopped) server.child.kill("SIGKILL");
    }
  });

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it("serves HTTP and WebSocket upgrades on the 127.0.0.1 and [::1] sockets systemd passed in", async () => {
    const port = await freePort();
    const server = await activate([`127.0.0.1:${port}`, `[::1]:${port}`], port);

    expect(await health(`http://127.0.0.1:${port}`, server)).toBe(200);
    expect(await health(`http://[::1]:${port}`, server)).toBe(200);
    expect(await upgrade("127.0.0.1", port)).toBe(VIEWER_PROTOCOL);
    expect(await upgrade("[::1]", port)).toBe(VIEWER_PROTOCOL);
    expect(server.child.exitCode).toBeNull();
  }, 30_000);

  it("refuses a wildcard socket: exits 1 without answering and names the address", async () => {
    const port = await freePort();
    const server = await activate([`0.0.0.0:${port}`], port);

    await expect(
      fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(STARTUP_MS) }),
    ).rejects.toThrow();
    expect(await server.exited).toBe(1);
    expect(server.output()).toContain(`as fd 3: it is 0.0.0.0:${port}, and Oriel serves only 127.0.0.1 and ::1`);
  }, 30_000);

  it("refuses a loopback socket on another port than ORIEL_PORT", async () => {
    const port = await freePort();
    let configured = await freePort();
    while (configured === port) configured = await freePort();
    const server = await activate([`127.0.0.1:${port}`], configured);

    await expect(
      fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(STARTUP_MS) }),
    ).rejects.toThrow();
    expect(await server.exited).toBe(1);
    expect(server.output()).toContain(
      `as fd 3: it is 127.0.0.1:${port}, and Oriel serves only 127.0.0.1 and ::1 on port ${configured}`,
    );
  }, 30_000);

  it("refuses a later socket on another port, after taking the first", async () => {
    const port = await freePort();
    let other = await freePort();
    while (other === port) other = await freePort();
    const server = await activate([`127.0.0.1:${port}`, `[::1]:${other}`], port);

    await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(STARTUP_MS) }).catch(() => null);
    expect(await server.exited).toBe(1);
    expect(server.output()).toContain(
      `as fd 4: it is [::1]:${other}, and Oriel serves only 127.0.0.1 and ::1 on port ${port}`,
    );
  }, 30_000);
});
