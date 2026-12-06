import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHALLENGE_HEADER, PROOF_HEADER } from "@oriel/shared";
import { afterEach, describe, expect, it } from "vitest";
import { freePort, listenTestApp, type ListeningApp } from "../../testing/listenTestApp.js";

const LINK_SCRIPT = fileURLToPath(new URL("../../../../scripts/link.mjs", import.meta.url));
const LINK_TIMEOUT_MS = 15_000;

let oriel: ListeningApp | undefined;
let home: string | undefined;
const relays: Server[] = [];

afterEach(async () => {
  for (const relay of relays.splice(0)) {
    relay.closeAllConnections();
    await new Promise((resolve) => relay.close(resolve));
  }
  await oriel?.close();
  oriel = undefined;
  if (home) rmSync(home, { recursive: true, force: true });
  home = undefined;
});

interface LinkRun {
  code: number;
  stdout: string;
  stderr: string;
}

function runLink(port: number): Promise<LinkRun> {
  home = mkdtempSync(join(tmpdir(), "oriel-link-"));
  const env = { HOME: home, XDG_CONFIG_HOME: home, ORIEL_SECRET_FILE: oriel?.secretFile ?? join(home, "none") };
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [LINK_SCRIPT, "--port", String(port)],
      { env, timeout: LINK_TIMEOUT_MS },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

function askOriel(orielPort: number, challenge: string | undefined): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: `localhost:${orielPort}` };
    if (challenge !== undefined) headers[CHALLENGE_HEADER] = challenge;
    const req = request({ host: "127.0.0.1", port: orielPort, path: "/api/health", headers, agent: false }, (res) => {
      res.resume();
      const proof = res.headers[PROOF_HEADER];
      resolve(typeof proof === "string" ? proof : undefined);
    });
    req.on("error", reject);
    req.end();
  });
}

function redeem(port: number, link: string): Promise<number> {
  const body = JSON.stringify({ code: new URLSearchParams(new URL(link).hash.slice(1)).get("code") });
  const page = `oriel.localhost:${port}`;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method: "POST",
        path: "/api/session",
        agent: false,
        headers: {
          host: page,
          origin: `http://${page}`,
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

async function relay(port: number, hosts: string[], orielPort: number): Promise<void> {
  for (const host of hosts) {
    const server = createServer((req, res) => {
      const challenge = req.headers[CHALLENGE_HEADER];
      void askOriel(orielPort, typeof challenge === "string" ? challenge : undefined).then(
        (proof) => {
          if (proof !== undefined) res.setHeader(PROOF_HEADER, proof);
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ ok: true }));
        },
        () => res.end(),
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host, port, exclusive: true }, resolve);
    });
    relays.push(server);
  }
}

describe("npm run link's identity check", () => {
  it("prints a link when Oriel proves itself on both loopback addresses", async () => {
    const port = await freePort();
    oriel = await listenTestApp(undefined, { port, hosts: ["127.0.0.1", "::1"] });
    const result = await runLink(port);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(new RegExp(`^http://oriel\\.localhost:${port}/#code=[\\w.-]+\\n$`));
    expect(result.stderr).toBe("");
    expect(await redeem(port, result.stdout.trim())).toBe(200);
  });

  it("prints a link when Oriel answers on 127.0.0.1 and nothing listens on ::1", async () => {
    const port = await freePort();
    oriel = await listenTestApp(undefined, { port });
    const result = await runLink(port);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(`http://oriel.localhost:${port}/#code=`);
    expect(await redeem(port, result.stdout.trim())).toBe(200);
  });

  it("prints no link when something on [::1] relays the challenge to Oriel on 127.0.0.1", async () => {
    const port = await freePort();
    oriel = await listenTestApp(undefined, { port });
    await relay(port, ["::1"], port);
    const result = await runLink(port);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(`[::1]:${port} answered HTTP 200 without Oriel's proof`);
  });

  it("prints no link when another port relays the challenge to Oriel", async () => {
    const port = await freePort();
    oriel = await listenTestApp(undefined, { port, hosts: ["127.0.0.1", "::1"] });
    const other = await freePort();
    await relay(other, ["127.0.0.1", "::1"], port);
    const result = await runLink(other);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(`127.0.0.1:${other} answered HTTP 200 without Oriel's proof`);
  });
});
